DROP TRIGGER delivery_order_status_from_connection ON delivery_catalog_connections;
DROP TRIGGER delivery_order_status_from_receipt ON delivery_external_orders;
DROP TRIGGER delivery_order_status_from_order ON orders;
DROP FUNCTION wake_delivery_order_status();
DROP FUNCTION enqueue_delivery_order_status(uuid,uuid);
DELETE FROM async_signals WHERE channel='delivery_order_status';
DROP TABLE delivery_order_status_state;
