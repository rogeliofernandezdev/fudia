ALTER TABLE delivery_catalog_providers
    ADD COLUMN config_revision bigint NOT NULL DEFAULT 1,
    ADD COLUMN verification jsonb;

ALTER TABLE delivery_catalog_connections
    ADD COLUMN active boolean NOT NULL DEFAULT true,
    ADD COLUMN verification jsonb,
    ADD COLUMN verified_provider_revision bigint;

ALTER TABLE delivery_catalog_publications
    ADD COLUMN external_product_id text;

CREATE INDEX delivery_catalog_publications_by_product
    ON delivery_catalog_publications (organization_id, product_id, location_id)
    WHERE status = 'published';
