package main

import (
	"bytes"
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
)

// TestConcurrentMigratorsApplyEachVersionOnce runs two migrators at the same
// time against a throwaway PostgreSQL (DATABASE_URL). Without the advisory
// lock both would try to apply the slow version and one would fail.
func TestConcurrentMigratorsApplyEachVersionOnce(t *testing.T) {
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("DATABASE_URL no configurado")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	nonce := time.Now().UnixNano()
	table := fmt.Sprintf("migrate_lock_probe_%d", nonce)
	version := fmt.Sprintf("zz_migrate_lock_probe_%d", nonce)
	dir := t.TempDir()
	path := filepath.Join(dir, version+".up.sql")
	body := fmt.Sprintf("CREATE TABLE %s(id int PRIMARY KEY); SELECT pg_sleep(0.6); INSERT INTO %s VALUES (1);", table, table)
	if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	cleanup, err := pgx.Connect(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer cleanup.Close(context.Background())
	t.Cleanup(func() {
		_, _ = cleanup.Exec(context.Background(), `DELETE FROM schema_migrations WHERE version=$1`, version)
		_, _ = cleanup.Exec(context.Background(), `DROP TABLE IF EXISTS `+table)
	})
	var wg sync.WaitGroup
	errs := make([]error, 2)
	outputs := make([]bytes.Buffer, 2)
	for i := range 2 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			conn, err := pgx.Connect(ctx, url)
			if err != nil {
				errs[i] = err
				return
			}
			defer conn.Close(context.Background())
			errs[i] = migrate(ctx, conn, []string{path}, &outputs[i])
		}()
	}
	wg.Wait()
	for i, err := range errs {
		if err != nil {
			t.Fatalf("migrator %d failed: %v", i, err)
		}
	}
	joined := outputs[0].String() + outputs[1].String()
	if strings.Count(joined, "migration "+version+" applied") != 1 || strings.Count(joined, "already applied") != 1 {
		t.Fatalf("version must be applied exactly once:\n%s", joined)
	}
	var rows int
	if err := cleanup.QueryRow(ctx, `SELECT count(*) FROM `+table).Scan(&rows); err != nil || rows != 1 {
		t.Fatalf("probe rows=%d err=%v", rows, err)
	}
	var held bool
	if err := cleanup.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND ((classid::bigint<<32)|objid::bigint)=$1)`, migrationLockKey).Scan(&held); err != nil || held {
		t.Fatalf("migration lock still held=%v err=%v", held, err)
	}
}
