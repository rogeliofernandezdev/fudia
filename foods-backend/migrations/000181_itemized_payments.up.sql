-- Selected quantities and immutable product snapshots belong to each charge.
ALTER TABLE payments ADD CONSTRAINT payments_itemized_scope_key UNIQUE(id,order_id,organization_id,location_id);
ALTER TABLE order_items ADD CONSTRAINT order_items_payment_scope_key UNIQUE(id,order_id,organization_id);
CREATE TABLE payment_items (
 payment_id uuid NOT NULL,
 order_id uuid NOT NULL,
 order_item_id uuid NOT NULL,
 organization_id uuid NOT NULL,
 location_id uuid NOT NULL,
 name text NOT NULL,
 qty numeric(10,2) NOT NULL CHECK(qty>0),
 unit_price numeric(12,2) NOT NULL CHECK(unit_price>=0),
 line_total numeric(12,2) NOT NULL CHECK(line_total>=0),
 PRIMARY KEY(payment_id,order_item_id),
 FOREIGN KEY(payment_id,order_id,organization_id,location_id) REFERENCES payments(id,order_id,organization_id,location_id),
 FOREIGN KEY(order_item_id,order_id,organization_id) REFERENCES order_items(id,order_id,organization_id)
);
CREATE INDEX payment_items_order_idx ON payment_items(organization_id,location_id,order_id);
ALTER TABLE fiscal_documents ADD COLUMN payment_id uuid;
ALTER TABLE fiscal_documents ADD CONSTRAINT fiscal_documents_payment_scope_fk FOREIGN KEY(payment_id,organization_id,location_id) REFERENCES payments(id,organization_id,location_id);
DROP INDEX fiscal_documents_one_per_order_idx;
CREATE UNIQUE INDEX fiscal_documents_one_per_order_idx ON fiscal_documents(organization_id,order_id)
 WHERE payment_id IS NULL AND document_type IN ('invoice','receipt') AND status <> 'CANCELLED';
CREATE UNIQUE INDEX fiscal_documents_one_per_payment_idx ON fiscal_documents(organization_id,payment_id)
 WHERE payment_id IS NOT NULL AND document_type IN ('invoice','receipt') AND status <> 'CANCELLED';
