-- Ephemeral, authorized read-model subscriptions. Persistent identifiers still
-- come exclusively from PostgreSQL. A hash is a session reference, not a token.
CREATE TABLE live_read_models (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    uid text NOT NULL,
    organization_id uuid NOT NULL REFERENCES organizations(id),
    location_id uuid NOT NULL REFERENCES locations(id),
    user_id uuid REFERENCES users(id),
    session_hash bytea CHECK (octet_length(session_hash)=32),
    principal_kind text NOT NULL DEFAULT 'admin' CHECK(principal_kind IN ('admin','courier')),
    source text NOT NULL CHECK (length(source)<=2048),
    topics text[] NOT NULL,
    payload jsonb NOT NULL,
    status integer NOT NULL DEFAULT 200,
    revision bigint NOT NULL DEFAULT nextval('async_signal_revision_seq'),
    throttle_ms integer NOT NULL DEFAULT 0 CHECK(throttle_ms BETWEEN 0 AND 60000),
    refresh_after timestamptz NOT NULL DEFAULT '-infinity',
    expires_at timestamptz NOT NULL DEFAULT now()+interval '5 minutes',
    UNIQUE(uid,source)
);
CREATE INDEX live_read_models_scope_idx ON live_read_models(organization_id,location_id,expires_at);
CREATE INDEX live_read_models_topics_idx ON live_read_models USING gin(topics);

-- Revoking a session or changing its context invalidates its previous grant.
CREATE FUNCTION notify_live_session_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM emit_live_change(OLD.organization_id::text||':'||OLD.location_id::text||':access');
  RETURN NULL;
END $$;
CREATE TRIGGER sessions_live AFTER UPDATE OR DELETE ON sessions
FOR EACH ROW EXECUTE FUNCTION notify_live_session_change();

CREATE FUNCTION emit_live_change(payload text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO async_signals(channel,scope,payload)
  VALUES('firestore',payload,jsonb_build_object('organization',split_part(payload,':',1),
    'location',split_part(payload,':',2),'topic',split_part(payload,':',3)))
  ON CONFLICT(channel,scope) DO UPDATE SET revision=nextval('async_signal_revision_seq'),updated_at=now();
  PERFORM pg_notify('foods_live',payload);
END $$;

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
  PERFORM emit_live_change(organization::text || ':' || COALESCE(location::text, '') || ':' || TG_ARGV[0]);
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
    PERFORM emit_live_change(organization::text || '::access');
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
      PERFORM emit_live_change(dispatch.organization_id::text || ':' || dispatch.location_id::text || ':courier.' || dispatch.id::text);
    END LOOP;
  ELSE
    IF TG_OP = 'DELETE' THEN dispatch := OLD; ELSE dispatch := NEW; END IF;
    PERFORM emit_live_change(dispatch.organization_id::text || ':' || dispatch.location_id::text || ':courier.' || dispatch.id::text);
  END IF;
  RETURN NULL;
END;
$$;
