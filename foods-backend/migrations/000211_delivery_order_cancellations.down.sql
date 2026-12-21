-- Preserve confirmed cancellations and their native order association.
DO $$
BEGIN
 IF EXISTS (SELECT FROM delivery_external_orders WHERE status='cancelled' AND order_id IS NOT NULL) THEN
   RAISE EXCEPTION 'Existing cancelled native orders require the cancellation schema';
 END IF;
END $$;
ALTER TABLE delivery_external_orders DROP CONSTRAINT delivery_external_order_native_state;
ALTER TABLE delivery_external_orders ADD CONSTRAINT delivery_external_orders_check
 CHECK ((status='accepted')=(order_id IS NOT NULL));
