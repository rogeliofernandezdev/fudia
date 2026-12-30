package postgres

import "context"

// CaptureOrderCosts runs after consumption, with its inventory/batch locks still
// held. Rounds only capture their new lines; changing a recipe or buying stock
// later cannot revalue a previously captured sale. Missing valuations stay NULL.
func (r *Stock) CaptureOrderCosts(ctx context.Context, s scope, orderID string, recipesEnabled bool) error {
	_, err := r.db(ctx).Exec(ctx, `
 WITH lines AS MATERIALIZED (
   SELECT i.* FROM order_items i
   JOIN orders o ON o.id=i.order_id AND o.organization_id=i.organization_id
   WHERE i.organization_id=$1 AND o.location_id=$2 AND o.id=$3
     AND i.created_at=transaction_timestamp()
     AND NOT EXISTS (SELECT 1 FROM order_item_cost_snapshots c WHERE c.order_item_id=i.id)
 ), targets AS (
   SELECT id AS line_id,product_id,1 AS quantity FROM lines WHERE item_type='product'
   UNION ALL
   SELECT l.id,s.option_product_id,s.quantity FROM lines l
   JOIN order_item_combo_selections s ON s.order_item_id=l.id AND s.organization_id=l.organization_id
 ), valuations AS (
   SELECT t.line_id,
     t.quantity * CASE
       WHEN $4 AND pr.consumption_mode='batch' THEN ba.unit_cost
       WHEN $4 AND pr.id IS NOT NULL THEN rc.unit_cost
       WHEN p.quantity_control='inventory' THEN NULLIF(sb.average_unit_cost,0)
       ELSE NULL
     END AS unit_cost
   FROM targets t
   LEFT JOIN products p ON p.id=t.product_id AND p.organization_id=$1
   LEFT JOIN product_recipes pr ON pr.product_id=p.id AND pr.organization_id=$1 AND pr.active
   LEFT JOIN inventory_items ii ON ii.product_id=p.id AND ii.organization_id=$1 AND ii.active
   LEFT JOIN stock_balances sb ON sb.inventory_item_id=ii.id AND sb.organization_id=$1 AND sb.location_id=$2
   LEFT JOIN LATERAL (
     SELECT CASE WHEN count(*)>0 AND bool_and(COALESCE(b.average_unit_cost>0,false))
       THEN sum(ri.quantity / pr.yield_quantity / (1-ri.waste_percent/100) * b.average_unit_cost) END AS unit_cost
     FROM product_recipe_items ri
     LEFT JOIN stock_balances b ON b.inventory_item_id=ri.inventory_item_id AND b.organization_id=$1 AND b.location_id=$2
     WHERE ri.recipe_id=pr.id AND ri.organization_id=$1
   ) rc ON true
   LEFT JOIN LATERAL (
     SELECT CASE WHEN sum(a.quantity)>0 AND bool_and(a.unit_cost>0)
       THEN sum(a.quantity*a.unit_cost)/sum(a.quantity) END AS unit_cost
     FROM kitchen_batch_allocations a
     WHERE a.organization_id=$1 AND a.location_id=$2 AND a.order_id=$3 AND a.product_id=p.id
       AND a.created_at=transaction_timestamp()
   ) ba ON true
 ), costs AS (
   SELECT line_id,CASE WHEN bool_and(unit_cost IS NOT NULL) THEN sum(unit_cost) END AS unit_cost
   FROM valuations GROUP BY line_id
 )
 INSERT INTO order_item_cost_snapshots(order_item_id,organization_id,location_id,category_name,total_cost)
 SELECT l.id,$1,$2,COALESCE(mc.name,'Sin categoría'),
   CASE WHEN l.item_type='product' OR l.item_type='combo' THEN
     CASE WHEN NOT EXISTS (SELECT 1 FROM order_item_modifier_selections m WHERE m.organization_id=$1 AND m.order_item_id=l.id)
       THEN l.qty*c.unit_cost END
   END
 FROM lines l
 LEFT JOIN products p ON p.id=l.product_id AND p.organization_id=$1
 LEFT JOIN menu_categories mc ON mc.id=p.category_id AND mc.organization_id=$1
 LEFT JOIN costs c ON c.line_id=l.id
 ON CONFLICT (order_item_id) DO NOTHING`, s.OrganizationID, s.LocationID, orderID, recipesEnabled)
	return err
}
