ALTER TABLE delivery_external_orders DROP CONSTRAINT delivery_external_orders_check;
ALTER TABLE delivery_external_orders ADD CONSTRAINT delivery_external_order_native_state CHECK (
 (status='accepted' AND order_id IS NOT NULL)
 OR (status='cancelled')
 OR (status IN ('received','rejected') AND order_id IS NULL)
);
