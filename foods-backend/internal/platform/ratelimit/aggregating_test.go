package ratelimit

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"
)

// memoryStore emulates request_rate_limits for several replicas.
type memoryStore struct {
	mu     sync.Mutex
	now    func() time.Time
	hits   map[string]int
	expiry map[string]time.Time
	writes int
	fail   bool
}

func newMemoryStore(now func() time.Time) *memoryStore {
	return &memoryStore{now: now, hits: map[string]int{}, expiry: map[string]time.Time{}}
}

func (s *memoryStore) AddHits(_ context.Context, key string, n, limit int, window time.Duration) (int, time.Duration, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.fail {
		return 0, 0, errors.New("down")
	}
	s.writes++
	now := s.now()
	if !now.Before(s.expiry[key]) {
		s.hits[key] = 0
		s.expiry[key] = now.Add(window)
	}
	s.hits[key] = min(s.hits[key]+n, limit+1)
	return s.hits[key], s.expiry[key].Sub(now), nil
}

type clock struct{ t time.Time }

func (c *clock) now() time.Time { return c.t }

func TestAggregatingWritesOncePerBatch(t *testing.T) {
	c := &clock{t: time.Unix(1_000, 0)}
	store := newMemoryStore(c.now)
	limiter := NewAggregating(store, WithClock(c.now))
	allowed := 0
	for range 700 {
		ok, err := limiter.Allow(context.Background(), "session:a", 600, time.Minute)
		if err != nil {
			t.Fatal(err)
		}
		if ok {
			allowed++
		}
	}
	if allowed != 600 {
		t.Fatalf("allowed %d, want 600", allowed)
	}
	// 1 window opener + one write per 30 admitted requests, never per request.
	if store.writes > 25 {
		t.Fatalf("too many shared writes: %d", store.writes)
	}
	c.t = c.t.Add(61 * time.Second)
	if ok, _ := limiter.Allow(context.Background(), "session:a", 600, time.Minute); !ok {
		t.Fatal("new window must admit again")
	}
}

func TestAggregatingSmallLimitsStayExact(t *testing.T) {
	c := &clock{t: time.Unix(1_000, 0)}
	store := newMemoryStore(c.now)
	a, b := NewAggregating(store, WithClock(c.now)), NewAggregating(store, WithClock(c.now))
	allowed := 0
	for i := range 30 {
		limiter := a
		if i%2 == 1 {
			limiter = b
		}
		if ok, _ := limiter.Allow(context.Background(), "auth.login:x", 10, time.Minute); ok {
			allowed++
		}
	}
	if allowed != 10 {
		t.Fatalf("two replicas admitted %d, want exactly 10", allowed)
	}
}

func TestAggregatingBoundsCrossReplicaOvershoot(t *testing.T) {
	c := &clock{t: time.Unix(1_000, 0)}
	store := newMemoryStore(c.now)
	replicas := []*Aggregating{}
	for range 4 {
		replicas = append(replicas, NewAggregating(store, WithClock(c.now)))
	}
	const limit = 600
	allowed := 0
	for i := range 4000 {
		if ok, _ := replicas[i%4].Allow(context.Background(), "session:b", limit, time.Minute); ok {
			allowed++
		}
	}
	batch := limit / 20
	if allowed < limit || allowed > limit+4*(batch-1) {
		t.Fatalf("admitted %d, want between %d and %d", allowed, limit, limit+4*(batch-1))
	}
}

func TestAggregatingFailsClosedOnStoreError(t *testing.T) {
	c := &clock{t: time.Unix(1_000, 0)}
	store := newMemoryStore(c.now)
	store.fail = true
	limiter := NewAggregating(store, WithClock(c.now))
	if ok, err := limiter.Allow(context.Background(), "k", 100, time.Minute); ok || err == nil {
		t.Fatal("store error must deny with an error")
	}
	store.fail = false
	if ok, err := limiter.Allow(context.Background(), "k", 100, time.Minute); !ok || err != nil {
		t.Fatalf("recovered store: %v %v", ok, err)
	}
}

func TestAggregatingFlushesStaleHits(t *testing.T) {
	c := &clock{t: time.Unix(1_000, 0)}
	store := newMemoryStore(c.now)
	limiter := NewAggregating(store, WithClock(c.now))
	for range 3 {
		_, _ = limiter.Allow(context.Background(), "k", 600, time.Minute)
	}
	before := store.writes
	c.t = c.t.Add(6 * time.Second)
	_, _ = limiter.Allow(context.Background(), "k", 600, time.Minute)
	if store.writes != before+1 || store.hits["k"] != 4 {
		t.Fatalf("stale hits not flushed: writes=%d hits=%d", store.writes, store.hits["k"])
	}
}

func TestAggregatingBoundsMemory(t *testing.T) {
	c := &clock{t: time.Unix(1_000, 0)}
	store := newMemoryStore(c.now)
	limiter := NewAggregating(store, WithClock(c.now), WithMaxBuckets(2))
	for _, key := range []string{"a", "b", "c", "d"} {
		if ok, err := limiter.Allow(context.Background(), key, 5, time.Minute); !ok || err != nil {
			t.Fatalf("%s: %v %v", key, ok, err)
		}
	}
	if len(limiter.buckets) != 2 {
		t.Fatalf("buckets=%d", len(limiter.buckets))
	}
}
