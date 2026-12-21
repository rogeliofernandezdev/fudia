ALTER TABLE delivery_external_orders ADD COLUMN product_snapshots jsonb NOT NULL DEFAULT '{}'::jsonb;
