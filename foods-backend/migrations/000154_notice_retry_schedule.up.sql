-- Keep existing outboxes and their public contract; schedule retries instead
-- of immediately reclaiming every expired lease.
ALTER TABLE customer_notices ADD COLUMN next_attempt_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE delivery_partner_messages ADD COLUMN next_attempt_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX customer_notices_due_idx ON customer_notices(next_attempt_at,created_at) WHERE status='pending';
CREATE INDEX delivery_partner_messages_due_idx ON delivery_partner_messages(next_attempt_at,created_at) WHERE status='pending';
