ALTER TABLE delivery_catalog_connections
  DROP CONSTRAINT delivery_connection_outbound_complete,
  DROP COLUMN outbound_ciphertext,
  DROP COLUMN outbound_nonce,
  DROP COLUMN outbound_key_version,
  DROP COLUMN credential_revision;
