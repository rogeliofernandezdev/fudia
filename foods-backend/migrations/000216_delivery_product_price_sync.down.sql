DROP TRIGGER IF EXISTS delivery_price_from_product ON products;
DROP FUNCTION IF EXISTS wake_delivery_catalog_price();
DROP FUNCTION IF EXISTS enqueue_delivery_catalog_price(uuid,uuid,numeric);
