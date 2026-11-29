-- Stop new workers before running this rollback; the previous version has no fencing.
DROP INDEX fiscal_documents_abandoned_idx;
ALTER TABLE fiscal_documents DROP COLUMN locked_until;
ALTER TABLE fiscal_documents DROP COLUMN processing_token;
