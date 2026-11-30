package main

import (
	"context"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/foods-platform/foods-backend/internal/platform/config"
	"github.com/foods-platform/foods-backend/internal/platform/database"
	"github.com/jackc/pgx/v5"
)

// migrationLockKey identifies the session-level advisory lock that serializes
// every migrator against the same database (Cloud Run Job retries, a manual run
// and CI cannot interleave versions).
const migrationLockKey int64 = 0x666f6f64736d6967 // "foodsmig"

func main() {
	if err := config.LoadDotEnv(".env"); err != nil {
		exit("load configuration", err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	// DDL keeps the previous unbounded statement/lock behaviour unless the
	// operator sets DATABASE_*_TIMEOUT for this job explicitly.
	db, err := database.OpenWith(ctx, database.MaintenanceSessionTimeouts)
	if err != nil {
		exit("connect database", err)
	}
	defer db.Close()
	conn, err := db.Acquire(ctx)
	if err != nil {
		exit("connect database", err)
	}
	defer conn.Release()
	files, err := filepath.Glob(filepath.Join("migrations", "*.up.sql"))
	if err != nil {
		exit("find migrations", err)
	}
	if err = migrate(ctx, conn.Conn(), files, os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

// migrate applies pending versions while holding the migration advisory lock
// on this single connection for the whole run. A concurrent migrator waits for
// the lock and then sees the versions already applied.
func migrate(ctx context.Context, conn *pgx.Conn, files []string, out io.Writer) (err error) {
	if _, err = conn.Exec(ctx, `SELECT pg_advisory_lock($1)`, migrationLockKey); err != nil {
		return fmt.Errorf("acquire migration lock: %w", err)
	}
	defer func() {
		// The lock is released explicitly; closing the session also releases it.
		unlockCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if _, unlockErr := conn.Exec(unlockCtx, `SELECT pg_advisory_unlock($1)`, migrationLockKey); unlockErr != nil && err == nil {
			err = fmt.Errorf("release migration lock: %w", unlockErr)
		}
	}()
	if _, err = conn.Exec(ctx, `CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`); err != nil {
		return fmt.Errorf("prepare migration history: %w", err)
	}
	sort.Strings(files)
	for _, path := range files {
		version := strings.TrimSuffix(filepath.Base(path), ".up.sql")
		var applied bool
		if err = conn.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE version=$1)`, version).Scan(&applied); err != nil {
			return fmt.Errorf("read migration history: %w", err)
		}
		if applied {
			fmt.Fprintf(out, "migration %s already applied\n", version)
			continue
		}
		sql, readErr := os.ReadFile(path)
		if readErr != nil {
			return fmt.Errorf("read migration: %w", readErr)
		}
		tx, beginErr := conn.Begin(ctx)
		if beginErr != nil {
			return fmt.Errorf("begin migration: %w", beginErr)
		}
		if _, err = tx.Exec(ctx, string(sql)); err == nil {
			_, err = tx.Exec(ctx, `INSERT INTO schema_migrations(version) VALUES($1)`, version)
		}
		if err != nil {
			_ = tx.Rollback(ctx)
			return fmt.Errorf("apply migration %s: %w", version, err)
		}
		if err = tx.Commit(ctx); err != nil {
			return fmt.Errorf("commit migration %s: %w", version, err)
		}
		fmt.Fprintf(out, "migration %s applied\n", version)
	}
	fmt.Fprintln(out, "database is up to date")
	return nil
}

func exit(step string, err error) { fmt.Fprintf(os.Stderr, "%s: %v\n", step, err); os.Exit(1) }
