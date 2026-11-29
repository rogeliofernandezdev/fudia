package database

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestSharedRateLimitIsAtomicAndExpires(t *testing.T) {
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("DATABASE_URL de PostgreSQL efímero no configurado")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	bucket := fmt.Sprintf("rate-test:%d", time.Now().UnixNano())
	hash := sha256.Sum256([]byte(bucket))
	defer pool.Exec(context.Background(), `DELETE FROM request_rate_limits WHERE bucket_hash=$1`, hex.EncodeToString(hash[:]))
	limiter := NewRateLimits(pool)
	results := make(chan bool, 20)
	failures := make(chan error, 20)
	var wg sync.WaitGroup
	for range 20 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			ok, err := limiter.Allow(ctx, bucket, 3, time.Minute)
			results <- ok
			failures <- err
		}()
	}
	wg.Wait()
	close(results)
	close(failures)
	for err := range failures {
		if err != nil {
			t.Fatal(err)
		}
	}
	accepted := 0
	for ok := range results {
		if ok {
			accepted++
		}
	}
	if accepted != 3 {
		t.Fatalf("accepted=%d", accepted)
	}
	if _, err := pool.Exec(ctx, `UPDATE request_rate_limits SET expires_at=now()-interval '1 second' WHERE bucket_hash=$1`, hex.EncodeToString(hash[:])); err != nil {
		t.Fatal(err)
	}
	if ok, err := limiter.Allow(ctx, bucket, 3, time.Minute); err != nil || !ok {
		t.Fatalf("expired window: %v %v", ok, err)
	}
}
