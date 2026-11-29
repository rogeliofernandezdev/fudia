-- Additive request journal. Business effects and result commit together.
CREATE TABLE operation_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 location_id uuid,
 user_id uuid NOT NULL,
 operation text NOT NULL CHECK (length(operation) BETWEEN 1 AND 200),
 key_hash text NOT NULL CHECK (length(key_hash)=64),
 request_hash text NOT NULL CHECK (length(request_hash)=64),
 result jsonb,
 created_at timestamptz NOT NULL DEFAULT now(),
 completed_at timestamptz,
 CONSTRAINT operation_requests_scope_key UNIQUE NULLS NOT DISTINCT (organization_id,location_id,user_id,operation,key_hash),
 CONSTRAINT operation_requests_completed CHECK ((result IS NULL) = (completed_at IS NULL))
);
CREATE INDEX operation_requests_completed_idx ON operation_requests(completed_at) WHERE completed_at IS NOT NULL;
