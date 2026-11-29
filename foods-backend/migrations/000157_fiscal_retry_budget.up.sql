-- Keep attempts monotonic for audit and fencing; manual retry grants another
-- bounded budget instead of erasing the attempt history.
ALTER TABLE fiscal_documents ADD COLUMN max_attempts integer NOT NULL DEFAULT 12 CHECK(max_attempts>0);
