-- Conserva la auditoría de reparaciones: retirar primero el código.
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM operation_repairs) THEN
  RAISE EXCEPTION 'operation_repairs contains audited repairs; retain the table and roll back application code only';
 END IF;
END $$;
DROP TABLE operation_repairs;
DROP INDEX IF EXISTS mailing_messages_terminal_idx;
DROP INDEX IF EXISTS delivery_partner_messages_dispatched_idx;
DROP INDEX IF EXISTS customer_notices_dispatched_idx;
