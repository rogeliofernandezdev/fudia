DELETE FROM async_signals WHERE channel = 'delivery_catalog';
DROP TABLE delivery_catalog_publications;
DROP TABLE delivery_catalog_connections;
DROP FUNCTION signal_delivery_catalog_publication();
