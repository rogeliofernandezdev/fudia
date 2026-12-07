-- Refuse a rollback that would discard the identity of individual receipts.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM payment_items) OR EXISTS(SELECT 1 FROM fiscal_documents WHERE payment_id IS NOT NULL) THEN
  RAISE EXCEPTION 'Itemized payment data exists; retain migration 181 or restore a pre-migration backup';
 END IF;
END $$;
DROP INDEX fiscal_documents_one_per_payment_idx;
DROP INDEX fiscal_documents_one_per_order_idx;
ALTER TABLE fiscal_documents DROP CONSTRAINT fiscal_documents_payment_scope_fk;
ALTER TABLE fiscal_documents DROP COLUMN payment_id;
CREATE UNIQUE INDEX fiscal_documents_one_per_order_idx ON fiscal_documents(organization_id,order_id)
 WHERE document_type IN ('invoice','receipt') AND status <> 'CANCELLED';
DROP TABLE payment_items;
ALTER TABLE order_items DROP CONSTRAINT order_items_payment_scope_key;
ALTER TABLE payments DROP CONSTRAINT payments_itemized_scope_key;
