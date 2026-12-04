-- Immutable valuation of each commercial line, captured in its order transaction
-- after stock consumption. Existing sales intentionally remain uncosted.
CREATE TABLE order_item_cost_snapshots (
  order_item_id uuid PRIMARY KEY,
  organization_id uuid NOT NULL,
  location_id uuid NOT NULL,
  category_name text NOT NULL,
  total_cost numeric(20,6) CHECK (total_cost >= 0),
  captured_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (order_item_id,organization_id) REFERENCES order_items(id,organization_id) ON DELETE CASCADE,
  FOREIGN KEY (location_id,organization_id) REFERENCES locations(id,organization_id)
);
CREATE INDEX order_item_cost_snapshots_scope_idx
  ON order_item_cost_snapshots(organization_id,location_id,order_item_id);

CREATE INDEX order_items_profitability_created_idx
  ON order_items(organization_id,created_at,order_id);
