package observability

import (
	"context"
	"log/slog"
	"os"
	"strings"
)

// ContextHandler enriches every record logged with a context (slog.*Context,
// Logger.*Context) with the request or job identifiers stored by With/StartJob:
// request_id, correlation_id, trace_id, span_id, job, organization_id and
// location_id. Keys the call already set are not repeated. Identifiers are
// technical values, never names, phones or tokens.
type ContextHandler struct {
	inner   slog.Handler
	project string
}

// NewContextHandler wraps inner. When GOOGLE_CLOUD_PROJECT is set, records
// with a trace also carry the Cloud Logging trace fields so logs and traces
// open together in the console.
func NewContextHandler(inner slog.Handler) *ContextHandler {
	return &ContextHandler{inner: inner, project: strings.TrimSpace(os.Getenv("GOOGLE_CLOUD_PROJECT"))}
}

func (h *ContextHandler) Enabled(ctx context.Context, level slog.Level) bool {
	return h.inner.Enabled(ctx, level)
}

func (h *ContextHandler) Handle(ctx context.Context, record slog.Record) error {
	m := From(ctx)
	if m == (Metadata{}) {
		return h.inner.Handle(ctx, record)
	}
	present := map[string]bool{}
	record.Attrs(func(a slog.Attr) bool {
		present[a.Key] = true
		return true
	})
	enriched := record.Clone()
	add := func(key, value string) {
		if value != "" && !present[key] {
			enriched.AddAttrs(slog.String(key, value))
		}
	}
	add("request_id", m.RequestID)
	add("correlation_id", m.CorrelationID)
	add("job", m.Job)
	add("trace_id", m.TraceID)
	add("span_id", m.SpanID)
	add("organization_id", m.OrganizationID)
	add("location_id", m.LocationID)
	if h.project != "" && m.TraceID != "" {
		add("logging.googleapis.com/trace", "projects/"+h.project+"/traces/"+m.TraceID)
		add("logging.googleapis.com/spanId", m.SpanID)
	}
	return h.inner.Handle(ctx, enriched)
}

func (h *ContextHandler) WithAttrs(attrs []slog.Attr) slog.Handler {
	return &ContextHandler{inner: h.inner.WithAttrs(attrs), project: h.project}
}

func (h *ContextHandler) WithGroup(name string) slog.Handler {
	return &ContextHandler{inner: h.inner.WithGroup(name), project: h.project}
}
