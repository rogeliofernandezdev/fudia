package observability

import (
	"context"
	"sync"
)

// Metadata travels with a request or a background item so every log record
// emitted under its context carries the same identifiers (see ContextHandler).
// RequestID identifies this hop; CorrelationID groups hops (an upstream
// X-Correlation-ID or, by default, the request ID); Job names the background
// work and, for an item, CorrelationID is derived from its persisted row.
type Metadata struct {
	CorrelationID, RequestID, Method, Path, OrganizationID, LocationID, TraceID, SpanID, Job string
}
type key struct{}
type metadata struct {
	sync.Mutex
	value Metadata
}

func With(ctx context.Context, m Metadata) context.Context {
	return context.WithValue(ctx, key{}, &metadata{value: m})
}
func From(ctx context.Context) Metadata {
	if ctx == nil {
		return Metadata{}
	}
	m, ok := ctx.Value(key{}).(*metadata)
	if !ok {
		return Metadata{}
	}
	m.Lock()
	defer m.Unlock()
	return m.value
}
func SetScope(ctx context.Context, organizationID, locationID string) {
	m, ok := ctx.Value(key{}).(*metadata)
	if !ok {
		return
	}
	m.Lock()
	defer m.Unlock()
	m.value.OrganizationID = organizationID
	m.value.LocationID = locationID
}

// setTrace records the active span identifiers on the shared metadata.
func setTrace(ctx context.Context, traceID, spanID string) {
	m, ok := ctx.Value(key{}).(*metadata)
	if !ok {
		return
	}
	m.Lock()
	defer m.Unlock()
	m.value.TraceID = traceID
	m.value.SpanID = spanID
}
