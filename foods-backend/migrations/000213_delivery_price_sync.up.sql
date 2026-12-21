ALTER TABLE delivery_catalog_publications
 ADD COLUMN desired_app_price numeric(12,2) CHECK (desired_app_price>=0),
 ADD COLUMN price_revision bigint,
 ADD COLUMN price_state text CHECK (price_state IN ('pending','retrying','applied','superseded','failed')),
 ADD COLUMN price_attempts integer NOT NULL DEFAULT 0,
 ADD COLUMN price_last_error text,
 ADD COLUMN price_confirmed_at timestamptz;
CREATE TRIGGER delivery_catalog_price_live AFTER UPDATE OF price_state,app_price ON delivery_catalog_publications
 FOR EACH ROW EXECUTE FUNCTION notify_live_change('catalog','row');
