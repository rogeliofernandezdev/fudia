ALTER TABLE delivery_catalog_connections
  ADD COLUMN credential_revision bigint NOT NULL DEFAULT 0,
  ADD COLUMN outbound_key_version integer,
  ADD COLUMN outbound_nonce bytea,
  ADD COLUMN outbound_ciphertext bytea,
  ADD CONSTRAINT delivery_connection_outbound_complete CHECK (
    (outbound_key_version IS NULL AND outbound_nonce IS NULL AND outbound_ciphertext IS NULL)
    OR (outbound_key_version IS NOT NULL AND outbound_nonce IS NOT NULL AND outbound_ciphertext IS NOT NULL
        AND outbound_key_version >= 1 AND octet_length(outbound_nonce) = 12 AND octet_length(outbound_ciphertext) >= 16)
  );

REVOKE ALL ON delivery_catalog_connections, delivery_catalog_providers, delivery_catalog_publications FROM PUBLIC;
DO $$
DECLARE api_role text;
BEGIN
    FOREACH api_role IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
        IF EXISTS (SELECT FROM pg_roles WHERE rolname=api_role) THEN
            EXECUTE format('REVOKE ALL ON delivery_catalog_connections, delivery_catalog_providers, delivery_catalog_publications, delivery_external_orders FROM %I', api_role);
        END IF;
    END LOOP;
END $$;
