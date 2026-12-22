CREATE TRIGGER delivery_external_orders_notices_live
    AFTER UPDATE OF status ON delivery_external_orders
    FOR EACH ROW EXECUTE FUNCTION notify_live_change('notices', 'row');
