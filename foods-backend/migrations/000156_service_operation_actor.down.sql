DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM operation_requests WHERE user_id IS NULL) THEN
  RAISE EXCEPTION 'service operation history must be preserved; roll back application code only';
 END IF;
END $$;
ALTER TABLE operation_requests ALTER COLUMN user_id SET NOT NULL;
