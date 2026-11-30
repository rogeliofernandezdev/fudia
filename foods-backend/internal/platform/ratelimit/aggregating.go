// Package ratelimit pre-aggregates request counters per instance before writing
// them to the shared PostgreSQL buckets.
package ratelimit

import (
	"context"
	"sync"
	"time"
)

// Store is the shared, cross-replica counter (database.RateLimits).
type Store interface {
	// AddHits adds n (>0) hits and returns the shared count, capped at
	// limit+1, and the time left in the current window.
	AddHits(ctx context.Context, bucket string, n, limit int, window time.Duration) (int, time.Duration, error)
}

// Aggregating answers most requests from memory and writes to the shared store
// once per batch: on the first request of a window, every BatchFraction of the
// limit, or when unsynced hits are older than FlushAfter.
//
// Cross-replica guarantee: a replica never admits more than limit requests
// counting the shared total it last read plus its own unsynced hits, and it
// never keeps more than batch-1 hits unsynced. With N replicas the shared total
// can therefore exceed the limit by at most N*(batch-1) requests per window,
// where batch = max(1, limit*BatchFraction). Limits of 20 or fewer are exact
// (batch 1: one write per request, as before).
type Aggregating struct {
	store         Store
	batchFraction float64
	flushAfter    time.Duration
	maxBuckets    int
	now           func() time.Time

	mu      sync.Mutex
	buckets map[string]*bucket
	calls   int
}

type bucket struct {
	mu       sync.Mutex
	shared   int // shared count read from the store, includes our synced hits
	pending  int // admitted locally, not yet written
	resetAt  time.Time
	syncedAt time.Time
}

// Option customizes an Aggregating limiter.
type Option func(*Aggregating)

// WithBatchFraction sets the share of the limit that may stay unsynced.
func WithBatchFraction(f float64) Option { return func(a *Aggregating) { a.batchFraction = f } }

// WithFlushAfter sets the maximum age of unsynced hits.
func WithFlushAfter(d time.Duration) Option { return func(a *Aggregating) { a.flushAfter = d } }

// WithClock replaces time.Now (tests).
func WithClock(now func() time.Time) Option { return func(a *Aggregating) { a.now = now } }

// WithMaxBuckets bounds memory; beyond it new buckets go straight to the store.
func WithMaxBuckets(n int) Option { return func(a *Aggregating) { a.maxBuckets = n } }

func NewAggregating(store Store, options ...Option) *Aggregating {
	a := &Aggregating{store: store, batchFraction: 0.05, flushAfter: 5 * time.Second, maxBuckets: 50000, now: time.Now, buckets: map[string]*bucket{}}
	for _, option := range options {
		option(a)
	}
	return a
}

func (a *Aggregating) batch(limit int) int {
	n := int(float64(limit) * a.batchFraction)
	if n < 1 {
		return 1
	}
	return n
}

// Allow implements the shared httpapi.RateLimiter contract. A store error is
// returned (the caller answers 503); a denied request is never counted.
func (a *Aggregating) Allow(ctx context.Context, key string, limit int, window time.Duration) (bool, error) {
	if limit <= 0 {
		return false, nil
	}
	b := a.bucketFor(key)
	if b == nil {
		hits, _, err := a.store.AddHits(ctx, key, 1, limit, window)
		return err == nil && hits <= limit, err
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	now := a.now()
	if !now.Before(b.resetAt) {
		// New window: hits left unsynced belong to the expired one.
		b.pending = 0
		return a.sync(ctx, b, key, 1, limit, window, now)
	}
	if b.shared+b.pending >= limit {
		return false, nil
	}
	b.pending++
	if b.pending >= a.batch(limit) || now.Sub(b.syncedAt) >= a.flushAfter {
		n := b.pending
		b.pending = 0
		// Earlier hits of the batch were already admitted; the request that
		// triggers the write is decided by the shared total (exact for batch 1).
		return a.sync(ctx, b, key, n, limit, window, now)
	}
	return true, nil
}

func (a *Aggregating) sync(ctx context.Context, b *bucket, key string, n, limit int, window time.Duration, now time.Time) (bool, error) {
	hits, remaining, err := a.store.AddHits(ctx, key, n, limit, window)
	if err != nil {
		b.resetAt = time.Time{}
		return false, err
	}
	b.shared = hits
	b.syncedAt = now
	b.resetAt = now.Add(remaining)
	return hits <= limit, nil
}

func (a *Aggregating) bucketFor(key string) *bucket {
	a.mu.Lock()
	defer a.mu.Unlock()
	if b, ok := a.buckets[key]; ok {
		return b
	}
	a.calls++
	if len(a.buckets) >= a.maxBuckets || a.calls%1024 == 0 {
		a.evictExpiredLocked()
	}
	if len(a.buckets) >= a.maxBuckets {
		return nil
	}
	b := &bucket{}
	a.buckets[key] = b
	return b
}

// evictExpiredLocked drops buckets whose window ended; their unsynced hits
// (always fewer than one batch) expire with the window.
func (a *Aggregating) evictExpiredLocked() {
	now := a.now()
	for key, b := range a.buckets {
		if b.mu.TryLock() {
			expired := !b.resetAt.IsZero() && !now.Before(b.resetAt)
			b.mu.Unlock()
			if expired {
				delete(a.buckets, key)
			}
		}
	}
}
