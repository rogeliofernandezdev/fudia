package database

import (
	"context"
	"errors"
	"github.com/foods-platform/foods-backend/internal/platform/observability"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/trace"
)

// queryTracer opens a client span per statement only inside an existing trace
// (request or job), so pool health checks and LISTEN do not create root spans.
// It records the operation verb and SQLSTATE, never the statement text or its
// arguments.
type queryTracer struct{ tracer trace.Tracer }

type querySpanKey struct{}
type queryTimeKey struct{}

func (q queryTracer) TraceQueryStart(ctx context.Context, _ *pgx.Conn, data pgx.TraceQueryStartData) context.Context {
	ctx = context.WithValue(ctx, queryTimeKey{}, time.Now())
	if q.tracer == nil || !trace.SpanContextFromContext(ctx).IsValid() {
		return ctx
	}
	operation := sqlOperation(data.SQL)
	ctx, span := q.tracer.Start(ctx, "db "+operation,
		trace.WithSpanKind(trace.SpanKindClient),
		trace.WithAttributes(attribute.String("db.system.name", "postgresql"), attribute.String("db.operation.name", operation)))
	return context.WithValue(ctx, querySpanKey{}, span)
}

func (q queryTracer) TraceQueryEnd(ctx context.Context, _ *pgx.Conn, data pgx.TraceQueryEndData) {
	if started, ok := ctx.Value(queryTimeKey{}).(time.Time); ok {
		observability.RecordDatabaseWork(ctx, 1, time.Since(started))
	}
	span, ok := ctx.Value(querySpanKey{}).(trace.Span)
	if !ok {
		return
	}
	if data.Err != nil {
		var pgErr *pgconn.PgError
		if errors.As(data.Err, &pgErr) {
			span.SetAttributes(attribute.String("db.response.status_code", pgErr.Code))
		}
		span.SetStatus(codes.Error, "")
	}
	span.End()
}

func sqlOperation(sql string) string {
	fields := strings.Fields(sql)
	if len(fields) == 0 {
		return "QUERY"
	}
	verb := strings.ToUpper(fields[0])
	switch verb {
	case "SELECT", "INSERT", "UPDATE", "DELETE", "WITH", "BEGIN", "COMMIT", "ROLLBACK", "SAVEPOINT", "RELEASE", "LISTEN", "NOTIFY", "SET", "CALL", "LOCK":
		return verb
	}
	return "QUERY"
}
