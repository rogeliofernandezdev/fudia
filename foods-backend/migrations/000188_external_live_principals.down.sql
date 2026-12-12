DROP TRIGGER live_user_identity ON users;
DROP FUNCTION notify_live_user_identity();
DROP TRIGGER partner_identity_live ON delivery_partners;
DROP TRIGGER partner_sessions_live ON delivery_partner_sessions;
DROP TRIGGER partner_operators_live ON delivery_partner_operators;
DROP TRIGGER partner_failed_live ON delivery_failed_deliveries;
DROP TRIGGER partner_orders_live ON orders;
DROP TRIGGER partner_dispatch_live ON delivery_dispatches;
DROP TRIGGER partner_offers_live ON delivery_dispatch_offers;
DROP FUNCTION notify_partner_read_models();
-- Only ephemeral subscriptions are removed on rollback; no business data.
DELETE FROM live_read_models WHERE principal_kind='partner' OR organization_id IS NULL OR location_id IS NULL;
ALTER TABLE live_read_models DROP CONSTRAINT live_read_models_principal_scope_check;
ALTER TABLE live_read_models DROP COLUMN principal_id;
ALTER TABLE live_read_models DROP COLUMN partner_id;
ALTER TABLE live_read_models DROP CONSTRAINT live_read_models_principal_kind_check;
ALTER TABLE live_read_models ADD CONSTRAINT live_read_models_principal_kind_check CHECK(principal_kind IN ('admin','courier'));
ALTER TABLE live_read_models ALTER COLUMN organization_id SET NOT NULL;
ALTER TABLE live_read_models ALTER COLUMN location_id SET NOT NULL;
