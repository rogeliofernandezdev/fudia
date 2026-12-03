package database

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// NewReportPool isolates on-demand report reads from operational connections.
// No ping, warmup or minimum connections: its first connection is opened only
// when a report acquires one. Authentication and tenant scope remain unchanged.
func NewReportPool(ctx context.Context, operational *pgxpool.Pool) (*pgxpool.Pool, error) {
	config := operational.Config()
	config.MaxConns = min(2, max(1, config.MaxConns/2))
	config.MinConns = 0
	config.MinIdleConns = 0
	config.MaxConnIdleTime = 30 * time.Second
	config.HealthCheckPeriod = 15 * time.Second
	config.ConnConfig.RuntimeParams["application_name"] = "foods-reports"
	config.ConnConfig.RuntimeParams["default_transaction_read_only"] = "on"
	config.ConnConfig.RuntimeParams["statement_timeout"] = "8000"
	config.ConnConfig.RuntimeParams["lock_timeout"] = "1000"
	config.ConnConfig.RuntimeParams["idle_in_transaction_session_timeout"] = "15000"
	return pgxpool.NewWithConfig(ctx, config)
}
