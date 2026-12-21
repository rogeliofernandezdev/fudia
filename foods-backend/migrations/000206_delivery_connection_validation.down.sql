DROP INDEX delivery_catalog_publications_by_product;
ALTER TABLE delivery_catalog_publications DROP COLUMN external_product_id;
ALTER TABLE delivery_catalog_connections DROP COLUMN verified_provider_revision, DROP COLUMN verification, DROP COLUMN active;
ALTER TABLE delivery_catalog_providers DROP COLUMN verification, DROP COLUMN config_revision;
