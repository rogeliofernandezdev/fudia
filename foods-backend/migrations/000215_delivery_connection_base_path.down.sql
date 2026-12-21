UPDATE delivery_catalog_connections
SET outbound_key_version=NULL, outbound_nonce=NULL, outbound_ciphertext=NULL,
    credential_revision=credential_revision+1, verification=NULL, verified_provider_revision=NULL,
    api_base_path=NULL
WHERE api_base_path IS NOT NULL;

ALTER TABLE delivery_catalog_connections
  DROP CONSTRAINT delivery_connection_base_path_complete,
  DROP COLUMN api_base_path;
