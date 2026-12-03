-- Period reports filter timestamps before grouping by local calendar day.
CREATE INDEX IF NOT EXISTS payment_tips_location_created_idx
  ON payment_tips(organization_id, location_id, created_at);

CREATE INDEX IF NOT EXISTS orders_cancelled_updated_idx
  ON orders(organization_id, location_id, updated_at DESC)
  WHERE status='cancelado';
