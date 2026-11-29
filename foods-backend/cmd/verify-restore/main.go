// verify-restore checks an isolated local restore without reading application .env.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "restore verification failed:", err)
		os.Exit(1)
	}
}
func run() error {
	cfg, err := pgxpool.ParseConfig(os.Getenv("RESTORE_DATABASE_URL"))
	if err != nil {
		return errors.New("invalid RESTORE_DATABASE_URL")
	}
	if (cfg.ConnConfig.Host != "127.0.0.1" && cfg.ConnConfig.Host != "localhost") || !strings.HasPrefix(cfg.ConnConfig.Database, "foods_restore_") {
		return errors.New("only localhost databases named foods_restore_* are allowed")
	}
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
