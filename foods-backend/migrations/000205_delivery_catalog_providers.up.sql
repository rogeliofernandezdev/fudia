CREATE TABLE delivery_catalog_providers (
    code text PRIMARY KEY CHECK (code ~ '^[a-z][a-z0-9-]{1,39}$'),
    name text NOT NULL,
    api_origin text NOT NULL,
    enabled boolean NOT NULL DEFAULT false,
    price_step_cents integer NOT NULL CHECK (price_step_cents BETWEEN 1 AND 100),
    key_version integer NOT NULL,
    nonce bytea NOT NULL,
    encrypted_credentials bytea NOT NULL
);

REVOKE ALL ON delivery_catalog_providers FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON delivery_catalog_providers FROM anon;
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON delivery_catalog_providers FROM authenticated;
    END IF;
END $$;

ALTER TABLE delivery_catalog_publications
    DROP CONSTRAINT delivery_catalog_publications_app_price_check,
    ADD CONSTRAINT delivery_catalog_publications_app_price_check CHECK (app_price >= 0);

ALTER TABLE delivery_catalog_connections
    ADD CONSTRAINT delivery_catalog_company_location_key UNIQUE (location_id, third_party_id);
