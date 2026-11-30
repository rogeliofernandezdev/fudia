package database

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type RateLimits struct{ pool *pgxpool.Pool }

func NewRateLimits(pool *pgxpool.Pool) *RateLimits { return &RateLimits{pool} }
func (r *RateLimits) Allow(ctx context.Context, bucket string, limit int, window time.Duration) (bool, error) {
	digest := sha256.Sum256([]byte(bucket))
	var allowed bool
	err := r.pool.QueryRow(ctx, `INSERT INTO request_rate_limits(bucket_hash,hits,expires_at)
 VALUES($1,1,now()+make_interval(secs=>$2))
 ON CONFLICT(bucket_hash) DO UPDATE SET
 hits=CASE WHEN request_rate_limits.expires_at<=now() THEN 1 ELSE LEAST(request_rate_limits.hits+1,$3+1) END,
 expires_at=CASE WHEN request_rate_limits.expires_at<=now() THEN excluded.expires_at ELSE request_rate_limits.expires_at END
 RETURNING hits<=$3`, hex.EncodeToString(digest[:]), window.Seconds(), limit).Scan(&allowed)
	return allowed, err
}

// AddHits adds n hits to the shared bucket in one statement and returns the
// shared count (capped at limit+1) and the time left in the window, measured
// by PostgreSQL so that replica clocks do not matter. Local pre-aggregation
// (platform/ratelimit) calls it once per batch instead of once per request.
func (r *RateLimits) AddHits(ctx context.Context, bucket string, n, limit int, window time.Duration) (int, time.Duration, error) {
	digest := sha256.Sum256([]byte(bucket))
	var hits int
	var remainingMS float64
	err := r.pool.QueryRow(ctx, `INSERT INTO request_rate_limits(bucket_hash,hits,expires_at)
 VALUES($1,LEAST($4::int,$3::int+1),now()+make_interval(secs=>$2))
 ON CONFLICT(bucket_hash) DO UPDATE SET
 hits=CASE WHEN request_rate_limits.expires_at<=now() THEN excluded.hits ELSE LEAST(request_rate_limits.hits+excluded.hits,$3+1) END,
 expires_at=CASE WHEN request_rate_limits.expires_at<=now() THEN excluded.expires_at ELSE request_rate_limits.expires_at END
 RETURNING hits, GREATEST(extract(epoch FROM expires_at-now())*1000,0)::float8`, hex.EncodeToString(digest[:]), window.Seconds(), limit, n).Scan(&hits, &remainingMS)
	return hits, time.Duration(remainingMS) * time.Millisecond, err
}

func (r *RateLimits) Purge(ctx context.Context) error {
	_, err := r.pool.Exec(ctx, `WITH expired AS (SELECT bucket_hash FROM request_rate_limits WHERE expires_at<now()-interval '1 hour' ORDER BY expires_at LIMIT 1000 FOR UPDATE SKIP LOCKED)
 DELETE FROM request_rate_limits r USING expired e WHERE r.bucket_hash=e.bucket_hash`)
	if err != nil {
		return err
	}
	// The hourly request-guard purge also clears expired anti-replay rows.
	return NewRequestSignatures(r.pool).Purge(ctx)
}
