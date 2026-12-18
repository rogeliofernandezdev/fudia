DROP TRIGGER IF EXISTS concierge_handoffs_live ON concierge_handoffs;
DROP INDEX IF EXISTS staff_notices_target_user_idx;
ALTER TABLE staff_notices DROP CONSTRAINT IF EXISTS staff_notices_target_user_fk;
ALTER TABLE staff_notices DROP COLUMN IF EXISTS target_user_id;
