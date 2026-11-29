// verify-restore checks an isolated local restore without reading application .env.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	allowRemote := flag.Bool("allow-remote-host", false, "allow a non-local host (for example a Cloud SQL clone); the database must still be foods_restore_* and the connection must use TLS or a /cloudsql socket")
	flag.Parse()
	if err := run(*allowRemote); err != nil {
		fmt.Fprintln(os.Stderr, "restore verification failed:", err)
		os.Exit(1)
	}
}

// validateTarget only admits an isolated restore: a foods_restore_* database on
// localhost or, with the explicit opt-in, on a remote host reached through TLS
// or the Cloud SQL socket. The checks always run in a read-only transaction.
func validateTarget(cfg *pgxpool.Config, allowRemote bool) error {
	if !strings.HasPrefix(cfg.ConnConfig.Database, "foods_restore_") {
		return errors.New("only databases named foods_restore_* are allowed")
	}
	host := cfg.ConnConfig.Host
	if host == "127.0.0.1" || host == "localhost" || host == "::1" {
		return nil
	}
	if !allowRemote {
		return errors.New("only localhost databases are allowed; pass -allow-remote-host for an isolated Cloud SQL clone")
	}
	if strings.HasPrefix(host, "/cloudsql/") || cfg.ConnConfig.TLSConfig != nil {
		return nil
	}
	return errors.New("a remote restore requires sslmode=require (or stronger) or a /cloudsql socket")
}

func run(allowRemote bool) error {
	cfg, err := pgxpool.ParseConfig(os.Getenv("RESTORE_DATABASE_URL"))
	if err != nil {
		return errors.New("invalid RESTORE_DATABASE_URL")
	}
	if err = validateTarget(cfg, allowRemote); err != nil {
		return err
	}
	// Defence in depth: every session of the pool starts read-only.
	cfg.ConnConfig.RuntimeParams["default_transaction_read_only"] = "on"
	cfg.MaxConns = 2
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return errors.New("cannot configure restore connection")
	}
	defer pool.Close()
	tx, err := pool.BeginTx(ctx, pgx.TxOptions{AccessMode: pgx.ReadOnly, IsoLevel: pgx.RepeatableRead})
	if err != nil {
		return errors.New("cannot connect to isolated restore")
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, `SET LOCAL statement_timeout='5s'`); err != nil {
		return errors.New("cannot bound restore queries")
	}
	report := map[string]int64{}
	checks := []struct{ name, query string }{
		{"migrations", `SELECT count(*) FROM schema_migrations`},
		{"organizations", `SELECT count(*) FROM organizations`},
		{"orders", `SELECT count(*) FROM orders`},
		{"payments", `SELECT count(*) FROM payments`},
		{"refunds", `SELECT count(*) FROM payment_refunds`},
		{"stock_movements", `SELECT count(*) FROM stock_movements`},
		{"fiscal_documents", `SELECT count(*) FROM fiscal_documents`},
		{"fiscal_files", `SELECT count(*) FROM fiscal_document_files`},
		{"operation_requests", `SELECT count(*) FROM operation_requests`},
		{"invalid_foreign_keys", `SELECT count(*) FROM pg_constraint WHERE contype='f' AND NOT convalidated`},
		{"negative_stock", `SELECT count(*) FROM stock_balances WHERE quantity<0`},
		{"inconsistent_paid_amount", `SELECT count(*) FROM orders o WHERE o.paid_amount<>
 COALESCE((SELECT sum(p.amount-COALESCE((SELECT sum(r.amount) FROM payment_refunds r WHERE r.payment_id=p.id AND r.organization_id=p.organization_id AND r.location_id=p.location_id),0))
 FROM payments p WHERE p.order_id=o.id AND p.organization_id=o.organization_id AND p.location_id=o.location_id),0)`},
	}
	for _, check := range checks {
		var n int64
		if err = tx.QueryRow(ctx, check.query).Scan(&n); err != nil {
			return fmt.Errorf("check %s could not execute", check.name)
		}
		report[check.name] = n
	}
	for _, name := range []string{"invalid_foreign_keys", "negative_stock", "inconsistent_paid_amount"} {
		if report[name] != 0 {
			return fmt.Errorf("%s=%d", name, report[name])
		}
	}
	return json.NewEncoder(os.Stdout).Encode(map[string]any{"readOnly": true, "checks": report})
}
