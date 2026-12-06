-- Scope courier updates to a dispatch ID, never to its private access token.
-- Coordinate-only updates do not wake the courier who just sent the location.
CREATE FUNCTION notify_courier_live_change() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  dispatch record;
BEGIN
  IF TG_TABLE_NAME = 'orders' THEN
    FOR dispatch IN SELECT id,organization_id,location_id FROM delivery_dispatches
      WHERE order_id=NEW.id AND organization_id=NEW.organization_id AND courier_token IS NOT NULL
    LOOP
      PERFORM pg_notify('foods_live',dispatch.organization_id::text || ':' || dispatch.location_id::text || ':courier.' || dispatch.id::text);
    END LOOP;
  ELSE
    IF TG_OP = 'DELETE' THEN dispatch := OLD; ELSE dispatch := NEW; END IF;
    PERFORM pg_notify('foods_live',dispatch.organization_id::text || ':' || dispatch.location_id::text || ':courier.' || dispatch.id::text);
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER delivery_courier_live AFTER UPDATE OF status,courier_token,courier_name,round,accepted_partner_id,delivery_issue_reported_at ON delivery_dispatches
  FOR EACH ROW WHEN (OLD IS DISTINCT FROM NEW) EXECUTE FUNCTION notify_courier_live_change();
CREATE TRIGGER delivery_courier_deleted_live AFTER DELETE ON delivery_dispatches
  FOR EACH ROW EXECUTE FUNCTION notify_courier_live_change();
CREATE TRIGGER delivery_courier_order_live AFTER UPDATE OF status,paid_amount,total,notes,address,reference,customer_name,customer_phone ON orders
  FOR EACH ROW WHEN (OLD IS DISTINCT FROM NEW) EXECUTE FUNCTION notify_courier_live_change();
