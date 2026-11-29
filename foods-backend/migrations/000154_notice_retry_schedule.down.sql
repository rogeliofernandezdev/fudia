DROP INDEX delivery_partner_messages_due_idx;
DROP INDEX customer_notices_due_idx;
ALTER TABLE delivery_partner_messages DROP COLUMN next_attempt_at;
ALTER TABLE customer_notices DROP COLUMN next_attempt_at;
