DELETE FROM async_signals WHERE channel='delivery_price';
DROP TRIGGER delivery_catalog_price_live ON delivery_catalog_publications;
ALTER TABLE delivery_catalog_publications
 DROP COLUMN price_confirmed_at,DROP COLUMN price_last_error,DROP COLUMN price_attempts,
 DROP COLUMN price_state,DROP COLUMN price_revision,DROP COLUMN desired_app_price;
