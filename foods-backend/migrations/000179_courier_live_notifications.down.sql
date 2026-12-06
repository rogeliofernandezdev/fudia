DROP TRIGGER IF EXISTS delivery_courier_order_live ON orders;
DROP TRIGGER IF EXISTS delivery_courier_deleted_live ON delivery_dispatches;
DROP TRIGGER IF EXISTS delivery_courier_live ON delivery_dispatches;
DROP FUNCTION IF EXISTS notify_courier_live_change();
