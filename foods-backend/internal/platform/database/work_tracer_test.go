package database

import (
	"context"
	"github.com/foods-platform/foods-backend/internal/platform/observability"
	"github.com/jackc/pgx/v5"
	"os"
	"testing"
	"time"
)

func TestQueryAndBatchWorkAreMeasuredWithoutTraceExporter(t *testing.T) {
	ctx, work := observability.WithDatabaseWork(context.Background())
	tracer := queryTracer{}
	query := tracer.TraceQueryStart(ctx, nil, pgx.TraceQueryStartData{SQL: "SELECT $1", Args: []any{"private"}})
	query = context.WithValue(query, queryTimeKey{}, time.Now().Add(-time.Millisecond))
	tracer.TraceQueryEnd(query, nil, pgx.TraceQueryEndData{})
	batch := tracer.TraceBatchStart(ctx, nil, pgx.TraceBatchStartData{})
	for range 3 {
		tracer.TraceBatchQuery(batch, nil, pgx.TraceBatchQueryData{})
	}
	tracer.TraceBatchEnd(batch, nil, pgx.TraceBatchEndData{})
	count, elapsed := work.Snapshot()
	if count != 4 || elapsed <= 0 {
		t.Fatalf("work count=%d elapsed=%v", count, elapsed)
	}
	_, other := observability.WithDatabaseWork(context.Background())
	if n, _ := other.Snapshot(); n != 0 {
		t.Fatal("request work leaked to another request")
	}
}

func TestOpenMeasuresRealQueryAndBatchWork(t *testing.T) {
	if os.Getenv("DATABASE_URL") == "" {
		t.Skip("DATABASE_URL no configurado")
	}
	pool, err := Open(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	ctx, work := observability.WithDatabaseWork(context.Background())
	var one int
	if err = pool.QueryRow(ctx, "SELECT 1").Scan(&one); err != nil {
		t.Fatal(err)
	}
	batch := &pgx.Batch{}
	batch.Queue("SELECT 2")
	batch.Queue("SELECT 3")
	results := pool.SendBatch(ctx, batch)
	if err = results.Close(); err != nil {
		t.Fatal(err)
	}
	if count, _ := work.Snapshot(); count != 3 {
		t.Fatalf("pool did not wire its request tracer: %d queries", count)
	}
}
