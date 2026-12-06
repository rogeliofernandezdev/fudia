package observability

import (
	"context"
	"sync/atomic"
	"time"
)

type databaseWorkKey struct{}

// DatabaseWork contains aggregate request work, never SQL text or arguments.
type DatabaseWork struct {
	count   atomic.Int64
	elapsed atomic.Int64
}

func WithDatabaseWork(ctx context.Context) (context.Context, *DatabaseWork) {
	work := &DatabaseWork{}
	return context.WithValue(ctx, databaseWorkKey{}, work), work
}
func RecordDatabaseWork(ctx context.Context, count int64, elapsed time.Duration) {
	if work, ok := ctx.Value(databaseWorkKey{}).(*DatabaseWork); ok {
		work.count.Add(count)
		work.elapsed.Add(int64(elapsed))
	}
}
func (w *DatabaseWork) Snapshot() (int64, time.Duration) {
	return w.count.Load(), time.Duration(w.elapsed.Load())
}
