DROP INDEX reservations_table_service_idx;
DROP INDEX reservations_order_idx;
ALTER TABLE reservations DROP CONSTRAINT reservations_order_fk, DROP COLUMN order_id,
  DROP CONSTRAINT reservations_status_check;
UPDATE reservations SET status='seated' WHERE status='attended';
ALTER TABLE reservations ADD CONSTRAINT reservations_status_check
  CHECK (status IN ('pending','confirmed','seated','cancelled','no_show'));
