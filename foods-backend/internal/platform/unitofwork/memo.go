package unitofwork

import (
	"context"
	"sync"
)

type memoKey struct{}
type memo struct {
	sync.Mutex
	values map[any]any
}

// WithMemo creates a cache owned by one transaction. Never reuse the returned
// context for another transaction; a new transaction gets a fresh cache.
func WithMemo(ctx context.Context) context.Context {
	return context.WithValue(ctx, memoKey{}, &memo{values: map[any]any{}})
}

// Memoize shares successful immutable reads only inside a transaction context.
// Direct calls retain fresh reads; failures are never cached. Keys must be
// comparable and include the reader and its authorization scope.
func Memoize[T any](ctx context.Context, key any, load func() (T, error)) (T, error) {
	cache, ok := ctx.Value(memoKey{}).(*memo)
	if !ok {
		return load()
	}
	cache.Lock()
	defer cache.Unlock()
	if value, ok := cache.values[key].(T); ok {
		return value, nil
	}
	value, err := load()
	if err == nil {
		cache.values[key] = value
	}
	return value, err
}
