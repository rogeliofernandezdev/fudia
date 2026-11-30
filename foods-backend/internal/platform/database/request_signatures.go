package database

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// RequestSignatures is the cross-replica anti-replay store of signed service
// requests (servicesign.ReplayStore).
type RequestSignatures struct{ pool *pgxpool.Pool }

func NewRequestSignatures(pool *pgxpool.Pool) *RequestSignatures { return &RequestSignatures{pool} }

// Remember stores the digest once; a second insert of the same signature is a
// replay and returns false. The unique key decides between concurrent replicas.
func (s *RequestSignatures) Remember(ctx context.Context, digest string, expiresAt time.Time) (bool, error) {
	tag, err := s.pool.Exec(ctx, `INSERT INTO service_request_signatures(signature_hash,expires_at) VALUES($1,$2) ON CONFLICT (signature_hash) DO NOTHING`, digest, expiresAt)
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() == 1, nil
}

// Purge removes signatures whose window ended, in bounded batches.
func (s *RequestSignatures) Purge(ctx context.Context) error {
	_, err := s.pool.Exec(ctx, `WITH expired AS (SELECT signature_hash FROM service_request_signatures WHERE expires_at<now() ORDER BY expires_at LIMIT 5000 FOR UPDATE SKIP LOCKED)
 DELETE FROM service_request_signatures s USING expired e WHERE s.signature_hash=e.signature_hash`)
	return err
}
