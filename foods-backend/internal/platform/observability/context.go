package observability

import (
	"context"
	"sync"
)

type Metadata struct{ CorrelationID, Method, Path, OrganizationID, LocationID, TraceID string }
type key struct{}
type metadata struct {
	sync.Mutex
	value Metadata
}

func With(ctx context.Context, m Metadata) context.Context {
	return context.WithValue(ctx, key{}, &metadata{value: m})
}
func From(ctx context.Context) Metadata {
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
