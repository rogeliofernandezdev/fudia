-- Delivery operators and global platform users have their own authorization;
-- they must never borrow a restaurant's organization/local scope.
ALTER TABLE live_read_models ALTER COLUMN organization_id DROP NOT NULL;
ALTER TABLE live_read_models ALTER COLUMN location_id DROP NOT NULL;
ALTER TABLE live_read_models DROP CONSTRAINT live_read_models_principal_kind_check;
ALTER TABLE live_read_models ADD CONSTRAINT live_read_models_principal_kind_check
 CHECK(principal_kind IN ('admin','courier','partner'));
ALTER TABLE live_read_models ADD COLUMN principal_id uuid REFERENCES delivery_partner_operators(id) ON DELETE CASCADE;
ALTER TABLE live_read_models ADD COLUMN partner_id uuid REFERENCES delivery_partners(id) ON DELETE CASCADE;
ALTER TABLE live_read_models ADD CONSTRAINT live_read_models_principal_scope_check CHECK (
 (principal_kind='partner' AND organization_id IS NULL AND location_id IS NULL AND user_id IS NULL
  AND principal_id IS NOT NULL AND partner_id IS NOT NULL AND session_hash IS NOT NULL)
 OR (principal_kind='admin' AND user_id IS NOT NULL AND session_hash IS NOT NULL AND principal_id IS NULL AND partner_id IS NULL)
 OR (principal_kind='courier' AND organization_id IS NOT NULL AND location_id IS NOT NULL AND principal_id IS NULL AND partner_id IS NULL)
);
CREATE INDEX live_read_models_partner_idx ON live_read_models(partner_id,expires_at) WHERE principal_kind='partner';

CREATE OR REPLACE FUNCTION notify_live_session_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO async_signals(channel,scope,payload) VALUES('firestore','session-user:'||OLD.user_id::text,
  jsonb_build_object('user',OLD.user_id::text,'topic','access'))
 ON CONFLICT(channel,scope) DO UPDATE SET revision=nextval('async_signal_revision_seq'),updated_at=now();
 IF OLD.organization_id IS NOT NULL THEN
  PERFORM emit_live_change(OLD.organization_id::text||':'||COALESCE(OLD.location_id::text,'')||':access');
 END IF;
 RETURN NULL;
END $$;

CREATE FUNCTION notify_live_user_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO async_signals(channel,scope,payload) VALUES('firestore','identity-user:'||NEW.id::text,
  jsonb_build_object('user',NEW.id::text,'topic','access'))
 ON CONFLICT(channel,scope) DO UPDATE SET revision=nextval('async_signal_revision_seq'),updated_at=now();
 RETURN NULL;
END $$;
CREATE TRIGGER live_user_identity AFTER UPDATE ON users FOR EACH ROW WHEN(OLD IS DISTINCT FROM NEW) EXECUTE FUNCTION notify_live_user_identity();

CREATE FUNCTION notify_partner_read_models() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 current_data jsonb := CASE WHEN TG_OP='DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
 previous_data jsonb := CASE WHEN TG_OP='INSERT' THEN '{}'::jsonb ELSE to_jsonb(OLD) END;
 partners uuid[] := '{}';
 owner uuid;
BEGIN
 IF TG_TABLE_NAME IN ('delivery_dispatch_offers','delivery_partner_operators','delivery_failed_deliveries') THEN
  partners := ARRAY[NULLIF(current_data->>'partner_id','')::uuid,NULLIF(previous_data->>'partner_id','')::uuid];
 ELSIF TG_TABLE_NAME='delivery_partners' THEN
  partners := ARRAY[(current_data->>'id')::uuid];
 ELSIF TG_TABLE_NAME='delivery_partner_sessions' THEN
  SELECT ARRAY[p.partner_id] INTO partners FROM delivery_partner_operators p WHERE p.id=(current_data->>'operator_id')::uuid;
 ELSIF TG_TABLE_NAME='delivery_dispatches' THEN
  SELECT array_agg(DISTINCT partner_id) INTO partners FROM (
   SELECT o.partner_id FROM delivery_dispatch_offers o WHERE o.dispatch_id=(current_data->>'id')::uuid
   UNION SELECT NULLIF(current_data->>'accepted_partner_id','')::uuid
   UNION SELECT NULLIF(previous_data->>'accepted_partner_id','')::uuid
  ) owners;
 ELSIF TG_TABLE_NAME='orders' THEN
  SELECT array_agg(DISTINCT o.partner_id) INTO partners FROM delivery_dispatch_offers o
   JOIN delivery_dispatches d ON d.id=o.dispatch_id WHERE d.order_id=(current_data->>'id')::uuid;
 END IF;
 FOR owner IN SELECT DISTINCT value FROM unnest(partners) value WHERE value IS NOT NULL LOOP
  INSERT INTO async_signals(channel,scope,payload) VALUES('firestore','partner:'||owner::text,
   jsonb_build_object('partner',owner::text,'topic','delivery-partner'))
  ON CONFLICT(channel,scope) DO UPDATE SET revision=nextval('async_signal_revision_seq'),updated_at=now();
 END LOOP;
 RETURN NULL;
END $$;
CREATE TRIGGER partner_offers_live AFTER INSERT OR UPDATE OR DELETE ON delivery_dispatch_offers FOR EACH ROW EXECUTE FUNCTION notify_partner_read_models();
CREATE TRIGGER partner_dispatch_live AFTER INSERT OR UPDATE OR DELETE ON delivery_dispatches FOR EACH ROW EXECUTE FUNCTION notify_partner_read_models();
CREATE TRIGGER partner_orders_live AFTER UPDATE ON orders FOR EACH ROW WHEN(OLD IS DISTINCT FROM NEW) EXECUTE FUNCTION notify_partner_read_models();
CREATE TRIGGER partner_failed_live AFTER INSERT OR UPDATE OR DELETE ON delivery_failed_deliveries FOR EACH ROW EXECUTE FUNCTION notify_partner_read_models();
CREATE TRIGGER partner_operators_live AFTER INSERT OR UPDATE OR DELETE ON delivery_partner_operators FOR EACH ROW EXECUTE FUNCTION notify_partner_read_models();
CREATE TRIGGER partner_sessions_live AFTER UPDATE OR DELETE ON delivery_partner_sessions FOR EACH ROW EXECUTE FUNCTION notify_partner_read_models();
CREATE TRIGGER partner_identity_live AFTER UPDATE OR DELETE ON delivery_partners FOR EACH ROW EXECUTE FUNCTION notify_partner_read_models();
