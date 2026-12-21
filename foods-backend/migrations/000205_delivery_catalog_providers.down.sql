ALTER TABLE delivery_catalog_connections DROP CONSTRAINT delivery_catalog_company_location_key;
ALTER TABLE delivery_catalog_publications
    DROP CONSTRAINT delivery_catalog_publications_app_price_check,
    ADD CONSTRAINT delivery_catalog_publications_app_price_check CHECK (app_price >= 0 AND mod(app_price * 10, 1) = 0);
DROP TABLE delivery_catalog_providers;
