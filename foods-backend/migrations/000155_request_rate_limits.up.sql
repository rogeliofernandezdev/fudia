-- Shared across replicas. Store hashed buckets, never email, IP or credentials.
CREATE TABLE request_rate_limits (
 bucket_hash text PRIMARY KEY CHECK(length(bucket_hash)=64),
 hits integer NOT NULL CHECK(hits>0),
 expires_at timestamptz NOT NULL
);
CREATE INDEX request_rate_limits_expiry_idx ON request_rate_limits(expires_at);
