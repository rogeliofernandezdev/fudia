ALTER TABLE fiscal_documents ADD COLUMN processing_token uuid;
ALTER TABLE fiscal_documents ADD COLUMN locked_until timestamptz;
CREATE INDEX fiscal_documents_abandoned_idx ON fiscal_documents(locked_until) WHERE status='SENDING';
