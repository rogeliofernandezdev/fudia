package database

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestReportPoolIsLazyReadOnlyAndCannotExhaustOperationalPool(t *testing.T) {
	if os.Getenv("DATABASE_URL") == "" {
		t.Skip("DATABASE_URL no configurado")
	}
	ctx := context.Background()
	config, err := pgxpool.ParseConfig(os.Getenv("DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	config.MaxConns = 1
	config.MinConns = 0
	config.MinIdleConns = 0
	operational, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer operational.Close()
	reports, err := NewReportPool(ctx, operational)
	if err != nil {
		t.Fatal(err)
	}
	defer reports.Close()
	if reports.Stat().TotalConns() != 0 {
		t.Fatal("report pool connected without a report")
	}
	reader, err := reports.Acquire(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer reader.Release()
	var readOnly string
	if err = reader.QueryRow(ctx, `SHOW default_transaction_read_only`).Scan(&readOnly); err != nil || readOnly != "on" {
		t.Fatalf("report connection is not read-only: %s %v", readOnly, err)
	}
	blocked, cancel := context.WithTimeout(ctx, 50*time.Millisecond)
	defer cancel()
	if conn, err := reports.Acquire(blocked); err == nil {
		conn.Release()
		t.Fatal("report pool exceeded its connection budget")
	}
	operationalCtx, stop := context.WithTimeout(ctx, 2*time.Second)
	defer stop()
	var value int
	if err = operational.QueryRow(operationalCtx, `SELECT 1`).Scan(&value); err != nil || value != 1 {
		t.Fatalf("busy reports blocked operational access: %v", err)
	}
	if operational.Config().ConnConfig.RuntimeParams["default_transaction_read_only"] == "on" {
		t.Fatal("report configuration changed the operational pool")
	}
}
