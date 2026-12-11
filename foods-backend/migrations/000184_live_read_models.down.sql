-- The original notification functions are restored below before removing the
-- helper; business tables and their data are preserved.
DROP TRIGGER IF EXISTS sessions_live ON sessions;
DROP FUNCTION IF EXISTS notify_live_session_change();

CREATE OR REPLACE FUNCTION notify_live_change() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  organization uuid;
  location uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    organization := OLD.organization_id;
    IF TG_ARGV[1] = 'row' THEN
      location := OLD.location_id;
    ELSIF TG_ARGV[1] = 'order' THEN
      SELECT o.location_id INTO location FROM orders o WHERE o.id = OLD.order_id;
    END IF;
  ELSE
    organization := NEW.organization_id;
    IF TG_ARGV[1] = 'row' THEN
      location := NEW.location_id;
    ELSIF TG_ARGV[1] = 'order' THEN
      SELECT o.location_id INTO location FROM orders o WHERE o.id = NEW.order_id;
    END IF;
  END IF;
  PERFORM pg_notify('foods_live', organization::text || ':' || COALESCE(location::text, '') || ':' || TG_ARGV[0]);
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION notify_live_access_change() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  organization uuid;
BEGIN
  SELECT r.organization_id INTO organization FROM roles r
  WHERE r.id = CASE WHEN TG_OP = 'DELETE' THEN OLD.role_id ELSE NEW.role_id END;
  IF organization IS NOT NULL THEN
    PERFORM pg_notify('foods_live', organization::text || '::access');
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION notify_courier_live_change() RETURNS trigger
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
DROP FUNCTION emit_live_change(text);
DROP TABLE live_read_models;
