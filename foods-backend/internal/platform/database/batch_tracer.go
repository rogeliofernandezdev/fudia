package database

import (
	"context"
	"github.com/foods-platform/foods-backend/internal/platform/observability"
	"github.com/jackc/pgx/v5"
	"time"
)

// Batches bypass QueryTracer. Count their completed statements and measure the
// batch once so dashboard work is visible without double-counting elapsed time.
func (q queryTracer) TraceBatchStart(ctx context.Context, _ *pgx.Conn, _ pgx.TraceBatchStartData) context.Context {
	return context.WithValue(ctx, queryTimeKey{}, time.Now())
}
func (q queryTracer) TraceBatchQuery(ctx context.Context, _ *pgx.Conn, _ pgx.TraceBatchQueryData) {
	observability.RecordDatabaseWork(ctx, 1, 0)
}
func (q queryTracer) TraceBatchEnd(ctx context.Context, _ *pgx.Conn, _ pgx.TraceBatchEndData) {
	if started, ok := ctx.Value(queryTimeKey{}).(time.Time); ok {
		observability.RecordDatabaseWork(ctx, 0, time.Since(started))
	}
}
