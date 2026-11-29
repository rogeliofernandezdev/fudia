-- Preserve replay protection of confirmed operations during an application rollback.
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM operation_requests) THEN
  RAISE EXCEPTION 'operation_requests contains operations; retain the journal and roll back application code only';
 END IF;
END $$;
DROP TABLE operation_requests;
