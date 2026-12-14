package postgres

import (
	"context"
	"encoding/json"

	"github.com/foods-platform/foods-backend/internal/modules/reporting/domain"
	"github.com/foods-platform/foods-backend/internal/platform/database"
)

// Recognition follows the first full settlement, not each split payment. Refunds
// reduce revenue on their own date and do not imply that food returned to stock.
// Every cost is the immutable line valuation, never today's recipe or stock cost.
const profitabilityReportSQL = `WITH ` + reportWindowBoundsSQL + `,
 candidates AS MATERIALIZED (
   SELECT p.order_id FROM payments p CROSS JOIN bounds b
   WHERE p.organization_id=$1 AND p.location_id=$2 AND p.order_id IS NOT NULL
     AND p.created_at>=b.start_at AND p.created_at<b.end_at
   UNION
   SELECT p.order_id FROM payment_refunds f
   JOIN payments p ON p.id=f.payment_id AND p.organization_id=f.organization_id AND p.location_id=f.location_id
   CROSS JOIN bounds b
   WHERE f.organization_id=$1 AND f.location_id=$2 AND p.order_id IS NOT NULL
     AND f.created_at>=b.start_at AND f.created_at<b.end_at
   UNION
   SELECT i.order_id FROM order_items i
   JOIN orders o ON o.id=i.order_id AND o.organization_id=i.organization_id AND o.location_id=$2
   CROSS JOIN bounds b
   WHERE i.organization_id=$1 AND i.created_at>=b.start_at AND i.created_at<b.end_at
 UNION SELECT o.id FROM orders o CROSS JOIN bounds b WHERE o.organization_id=$1 AND o.location_id=$2 AND o.courtesy_closed_at>=b.start_at AND o.courtesy_closed_at<b.end_at
 ), events AS MATERIALIZED (
   SELECT o.id,o.total,o.delivery_fee,
     st.settled_at>=b.start_at AND st.settled_at<b.end_at AS sold,
     COALESCE(r.amount,0) AS refunded
   FROM candidates c
   JOIN orders o ON o.id=c.order_id AND o.organization_id=$1 AND o.location_id=$2
   CROSS JOIN bounds b
   JOIN LATERAL (
     SELECT min(i.created_at) AS born_at FROM order_items i
     WHERE i.order_id=o.id AND i.organization_id=$1
   ) birth ON birth.born_at IS NOT NULL
   JOIN LATERAL (
     WITH ledger AS (
       SELECT p.created_at,p.id,p.amount AS amount,0 AS kind
       FROM payments p WHERE p.organization_id=$1 AND p.location_id=$2 AND p.order_id=o.id
       UNION ALL
       SELECT f.created_at,f.id,-f.amount,1
       FROM payment_refunds f JOIN payments p ON p.id=f.payment_id AND p.organization_id=f.organization_id AND p.location_id=f.location_id
       WHERE f.organization_id=$1 AND f.location_id=$2 AND p.order_id=o.id
     ), balances AS (
       SELECT created_at,kind,sum(amount) OVER (ORDER BY created_at,kind,id ROWS UNBOUNDED PRECEDING) AS paid
       FROM ledger
     )
     SELECT COALESCE(o.courtesy_closed_at,CASE WHEN COALESCE((SELECT sum(amount) FROM ledger WHERE created_at<birth.born_at),0)>=o.total
       THEN birth.born_at
       ELSE (SELECT min(created_at) FROM balances WHERE kind=0 AND paid>=o.total AND created_at>=birth.born_at)
       END) AS settled_at
   ) st ON st.settled_at<b.end_at
   LEFT JOIN LATERAL (
     SELECT sum(f.amount) AS amount FROM payment_refunds f
     JOIN payments p ON p.id=f.payment_id AND p.organization_id=f.organization_id AND p.location_id=f.location_id
     WHERE f.organization_id=$1 AND f.location_id=$2 AND p.order_id=o.id
       AND f.created_at>=b.start_at AND f.created_at<b.end_at AND f.created_at>=st.settled_at
   ) r ON true
   WHERE (o.total>0 OR o.courtesy_closed_at IS NOT NULL) AND o.status<>'cancelado'
     AND (st.settled_at>=b.start_at OR COALESCE(r.amount,0)>0)
     AND ($5='' OR ` + reportServiceChannelSQL + `=$5)
 ), base_lines AS MATERIALIZED (
   SELECT i.product_id,i.name,i.qty,i.item_type,e.total,e.delivery_fee,e.sold,e.refunded,
     COALESCE(c.category_name,mc.name,'Sin categoría') AS category_name,c.total_cost,
     i.qty*i.unit_price-COALESCE(adj.amount,0) AS line_value,
     sum(i.qty*i.unit_price-COALESCE(adj.amount,0)) OVER (PARTITION BY i.order_id) AS line_total
   FROM events e JOIN order_items i ON i.order_id=e.id AND i.organization_id=$1
   LEFT JOIN (SELECT bi.order_item_id,sum(bi.amount) AS amount FROM order_benefit_items bi JOIN order_benefits ob ON ob.id=bi.benefit_id AND ob.organization_id=bi.organization_id WHERE ob.organization_id=$1 AND ob.location_id=$2 AND ob.voided_at IS NULL GROUP BY bi.order_item_id) adj ON adj.order_item_id=i.id
   LEFT JOIN order_item_cost_snapshots c ON c.order_item_id=i.id AND c.organization_id=$1 AND c.location_id=$2
   LEFT JOIN products p ON p.id=i.product_id AND p.organization_id=$1
   LEFT JOIN menu_categories mc ON mc.id=p.category_id AND mc.organization_id=$1
 ), lines AS MATERIALIZED (
   SELECT product_id,name,category_name,
     CASE WHEN sold THEN qty ELSE 0 END AS qty,
     COALESCE(CASE WHEN sold THEN 1 ELSE 0 END * line_value/NULLIF(line_total,0)*(total-delivery_fee),0)
       - COALESCE(refunded * line_value/NULLIF(line_total,0)*(total-delivery_fee)/NULLIF(total,0),0) AS net,
     refunded * line_value/NULLIF(line_total,0)*(total-delivery_fee)/NULLIF(total,0) AS refunds,
     total_cost IS NOT NULL AS costed,
     CASE WHEN sold THEN total_cost ELSE 0 END AS cost
   FROM base_lines WHERE item_type IN ('product','combo') AND line_total>=0
 ), aggregates AS (
   SELECT grouping(product_id,name,category_name) AS level,product_id,name,category_name,
     sum(qty) AS qty,sum(net) AS net,sum(refunds) AS refunds,
     COALESCE(sum(net) FILTER (WHERE costed),0) AS costed_sales,
     COALESCE(sum(cost) FILTER (WHERE costed),0) AS cost,
     COALESCE(sum(net) FILTER (WHERE NOT costed),0) AS uncosted_sales,
     count(*) FILTER (WHERE NOT costed)::int AS uncosted_lines,
     count(*) FILTER (WHERE costed)::int AS costed_lines
   FROM lines GROUP BY GROUPING SETS ((product_id,name,category_name),(category_name),())
 ), payloads AS (
   SELECT level,net,CASE WHEN costed_lines>0 THEN costed_sales-cost END AS margin,COALESCE(name,category_name,'') AS label,
     jsonb_build_object('name',COALESCE(name,category_name,''),'categoryName',COALESCE(category_name,''),
       'quantity',COALESCE(qty,0)::text,'salesNet',round(COALESCE(net,0),$6)::text,
       'refunds',round(COALESCE(refunds,0),$6)::text,
       'costedSales',round(costed_sales,$6)::text,'recordedCost',round(cost,$6)::text,
       'grossMargin',CASE WHEN costed_lines>0 THEN round(costed_sales-cost,$6)::text END,
       'marginPercent',CASE WHEN costed_lines>0 AND costed_sales>0 THEN round((costed_sales-cost)/costed_sales*100,2) END,
       'uncostedSales',round(uncosted_sales,$6)::text,'uncostedLines',uncosted_lines,'costedLines',costed_lines) AS payload
   FROM aggregates
 )
 SELECT
   (SELECT payload FROM payloads WHERE level=7) || jsonb_build_object(
     'productCount',(SELECT count(*) FROM payloads WHERE level=0),
     'courtesyCost',round(COALESCE((SELECT sum(bi.cost) FROM events e
       JOIN order_benefits ob ON ob.order_id=e.id AND ob.organization_id=$1 AND ob.location_id=$2 AND ob.kind='courtesy' AND ob.voided_at IS NULL
       JOIN order_benefit_items bi ON bi.benefit_id=ob.id AND bi.organization_id=$1 WHERE e.sold),0),$6)::text,
     'wasteCost',round(COALESCE((SELECT sum(k.waste_portions*k.unit_cost) FROM kitchen_batches k CROSS JOIN bounds b
       WHERE k.organization_id=$1 AND k.location_id=$2 AND k.status='closed' AND k.closed_at>=b.start_at AND k.closed_at<b.end_at),0),$6)::text,
     'staffCost',round(COALESCE((SELECT sum(k.staff_portions*k.unit_cost) FROM kitchen_batches k CROSS JOIN bounds b
       WHERE k.organization_id=$1 AND k.location_id=$2 AND k.status='closed' AND k.closed_at>=b.start_at AND k.closed_at<b.end_at),0),$6)::text),
   COALESCE((SELECT jsonb_agg(payload ORDER BY margin DESC NULLS LAST,net DESC,label) FROM (SELECT * FROM payloads WHERE level=0 ORDER BY margin DESC NULLS LAST,net DESC,label LIMIT 200) ranked),'[]'::jsonb),
   COALESCE((SELECT jsonb_agg(payload ORDER BY margin DESC NULLS LAST,net DESC,label) FROM payloads WHERE level=6),'[]'::jsonb)
`

func (r *Repository) ProfitabilityReport(ctx context.Context, s scope, meta domain.ReportMeta) (domain.ProfitabilityReport, error) {
	tx := database.ExecutorFor(ctx, r.pool)
	var out domain.ProfitabilityReport
	if _, err := tx.Exec(ctx, `SET LOCAL statement_timeout = '8s'`); err != nil {
		return out, err
	}
	var summary, products, categories []byte
	if err := tx.QueryRow(ctx, profitabilityReportSQL, s.OrganizationID, s.LocationID, meta.From, meta.To, meta.Channel, meta.CurrencyDecimals).Scan(&summary, &products, &categories); err != nil {
		return out, err
	}
	for _, v := range []struct {
		raw    []byte
		target any
	}{{summary, &out.Summary}, {products, &out.Products}, {categories, &out.Categories}} {
		if err := json.Unmarshal(v.raw, v.target); err != nil {
			return out, err
		}
	}
	return out, nil
}
