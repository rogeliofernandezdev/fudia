DROP TRIGGER orders_revision ON orders;
DROP FUNCTION advance_order_revision();
ALTER TABLE orders DROP COLUMN revision;
