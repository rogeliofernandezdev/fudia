ALTER TABLE delivery_catalog_connections
  ADD COLUMN api_base_path text,
  ADD CONSTRAINT delivery_connection_base_path_complete CHECK (
    api_base_path IS NULL OR (outbound_key_version IS NOT NULL AND length(api_base_path) BETWEEN 1 AND 2048)
  );
