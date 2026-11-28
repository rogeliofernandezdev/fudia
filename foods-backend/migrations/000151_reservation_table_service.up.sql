ALTER TABLE reservations
  DROP CONSTRAINT reservations_status_check,
  ADD CONSTRAINT reservations_status_check CHECK (status IN ('pending','confirmed','seated','attended','cancelled','no_show')),
  ADD COLUMN order_id uuid,
  ADD CONSTRAINT reservations_order_fk FOREIGN KEY (order_id,organization_id)
    REFERENCES orders(id,organization_id) ON DELETE SET NULL (order_id);

CREATE UNIQUE INDEX reservations_order_idx ON reservations(order_id) WHERE order_id IS NOT NULL;
CREATE INDEX reservations_table_service_idx ON reservations(organization_id,location_id,table_id,starts_at)
  WHERE status IN ('pending','confirmed','seated');

-- Link only unambiguous existing table accounts during their reserved period.
WITH matches AS (
  SELECT r.id,o.id AS order_id,count(*) OVER (PARTITION BY r.id) AS reservation_matches,
    count(*) OVER (PARTITION BY o.id) AS order_matches
  FROM reservations r JOIN orders o ON o.organization_id=r.organization_id AND o.location_id=r.location_id
    AND o.table_id=r.table_id AND o.channel IN ('salon','whatsapp') AND o.status<>'cancelado'
    AND o.created_at>=r.starts_at AND o.created_at<r.starts_at+make_interval(mins=>r.duration_minutes)
  WHERE r.status='seated'
)
UPDATE reservations r SET order_id=m.order_id,
  status=CASE WHEN o.completed_at IS NOT NULL AND (o.channel<>'salon' OR o.bill_closed_at IS NOT NULL)
    AND o.status='entregado' AND o.paid_amount>=o.total
    AND NOT EXISTS(SELECT 1 FROM order_service_items si WHERE si.order_id=o.id AND si.organization_id=o.organization_id AND si.status<>'entregado')
    THEN 'attended' ELSE r.status END
FROM matches m,orders o WHERE r.id=m.id AND o.id=m.order_id AND m.reservation_matches=1 AND m.order_matches=1;
