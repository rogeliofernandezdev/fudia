package postgres

import (
	"context"
	"encoding/json"
	"time"

	"github.com/foods-platform/foods-backend/internal/modules/menu/application"
)

// The number of statements is independent of the number of requested menus.
// Daily quota consumption is aggregated once across their shared options.
func (r *Catalog) OrderComboDetails(ctx context.Context, s scope, ids []string, day time.Time) (map[string]application.OrderComboSnapshot, error) {
	rows, err := r.db(ctx).Query(ctx, `
 WITH selected AS MATERIALIZED (
   SELECT p.*,l.timezone FROM products p
   JOIN menu_combos c ON c.product_id=p.id AND c.organization_id=p.organization_id
   JOIN locations l ON l.id=$3 AND l.organization_id=p.organization_id AND l.active
   WHERE p.id=ANY($1::uuid[]) AND p.organization_id=$2
 ), sold AS MATERIALIZED (
   SELECT oi.product_id,ssel.group_name,ssel.option_product_id,sum(oi.qty * ssel.quantity) AS quantity
   FROM selected p
   JOIN order_items oi ON oi.product_id=p.id AND oi.organization_id=p.organization_id
   JOIN orders ord ON ord.id=oi.order_id AND ord.organization_id=oi.organization_id
   JOIN order_item_combo_selections ssel ON ssel.order_item_id=oi.id AND ssel.organization_id=oi.organization_id
   WHERE ord.location_id=$3 AND ord.status<>'cancelado'
     AND ord.created_at>=($4::date::timestamp AT TIME ZONE p.timezone)
     AND ord.created_at<(($4::date+1)::timestamp AT TIME ZONE p.timezone)
   GROUP BY oi.product_id,ssel.group_name,ssel.option_product_id
 ), options AS MATERIALIZED (
   SELECT g.id AS group_id,o.sort_order,o.id,
     jsonb_build_object('productId',p.id,'name',p.name,'surcharge',o.surcharge::text,'quantity',o.quantity,
       'available',p.active
         AND (p.available_from IS NULL OR now()>=p.available_from)
         AND (p.available_until IS NULL OR now()<=p.available_until)
         AND (p.available_days IS NULL OR extract(dow FROM now() AT TIME ZONE chosen.timezone)::int=ANY(p.available_days))
         AND (p.available_until_time IS NULL OR (now() AT TIME ZONE chosen.timezone)::time<=p.available_until_time)
         AND COALESCE(pa.manual_status,'available')<>'sold_out',
       'quotaRemaining',CASE WHEN o.default_quota IS NULL THEN NULL
         ELSE greatest(0,o.default_quota-COALESCE(sold.quantity,0)) END) AS value
   FROM selected chosen
   JOIN menu_combo_groups g ON g.combo_product_id=chosen.id AND g.organization_id=chosen.organization_id
   JOIN menu_combo_options o ON o.group_id=g.id AND o.organization_id=g.organization_id
   JOIN products p ON p.id=o.option_product_id AND p.organization_id=o.organization_id
   LEFT JOIN product_availability pa ON pa.organization_id=p.organization_id AND pa.location_id=$3
     AND pa.product_id=p.id AND pa.business_date=$4
   LEFT JOIN sold ON sold.product_id=g.combo_product_id AND sold.group_name=g.name AND sold.option_product_id=o.option_product_id
 ), groups AS (
   SELECT g.combo_product_id,jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,
     'required',g.required,'minSelections',g.min_selections,'maxSelections',g.max_selections,
     'options',COALESCE((SELECT jsonb_agg(o.value ORDER BY o.sort_order,o.id) FROM options o WHERE o.group_id=g.id),'[]'::jsonb))
     ORDER BY g.sort_order,g.id) AS value
   FROM menu_combo_groups g JOIN selected p ON p.id=g.combo_product_id AND p.organization_id=g.organization_id
   GROUP BY g.combo_product_id
 )
 SELECT p.id::text,p.active
     AND (p.available_from IS NULL OR now()>=p.available_from)
     AND (p.available_until IS NULL OR now()<=p.available_until)
     AND (p.available_days IS NULL OR extract(dow FROM now() AT TIME ZONE p.timezone)::int=ANY(p.available_days))
     AND (p.available_until_time IS NULL OR (now() AT TIME ZONE p.timezone)::time<=p.available_until_time)
     AND COALESCE(pa.manual_status,'available')<>'sold_out',
   jsonb_build_object('id',p.id,'name',p.name,'description',p.description,'price',p.price::text,
     'imageUrl',p.image_url,'availableFrom',p.available_from::text,'availableUntil',p.available_until::text,
     'availableDays',p.available_days,'availableUntilTime',p.available_until_time::text,
     'groups',COALESCE(groups.value,'[]'::jsonb))
 FROM selected p
 LEFT JOIN product_availability pa ON pa.organization_id=p.organization_id AND pa.location_id=$3
   AND pa.product_id=p.id AND pa.business_date=$4
 LEFT JOIN groups ON groups.combo_product_id=p.id`, ids, s.OrganizationID, s.LocationID, day.Format("2006-01-02"))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make(map[string]application.OrderComboSnapshot, len(ids))
	for rows.Next() {
		var id string
		var snapshot application.OrderComboSnapshot
		var raw []byte
		if err = rows.Scan(&id, &snapshot.Available, &raw); err != nil {
			return nil, err
		}
		if err = json.Unmarshal(raw, &snapshot.Combo); err != nil {
			return nil, err
		}
		out[id] = snapshot
	}
	return out, rows.Err()
}
