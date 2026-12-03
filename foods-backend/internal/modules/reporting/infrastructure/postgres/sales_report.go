package postgres

import (
	"context"
	"encoding/json"

	"github.com/foods-platform/foods-backend/internal/modules/reporting/domain"
	"github.com/foods-platform/foods-backend/internal/platform/database"
)

// GROUPING SETS shares cash-flow aggregation across the summary and breakdowns,
// without multiplying split payments by order items. Settled orders are counted
// separately from cash flow, using the period-first projection.
const salesReportSQL = `WITH ` + reportWindowBoundsSQL + `,
` + reportPaidOrdersSQL + `,
movements AS (
  SELECT (p.created_at AT TIME ZONE b.timezone)::date AS day,
    CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END AS channel,
    p.method, p.amount AS gross, 0::numeric AS refunds, 0::numeric AS tips, 1 AS transactions
  FROM payments p
  JOIN orders o ON o.id=p.order_id AND o.organization_id=p.organization_id AND o.location_id=p.location_id
  CROSS JOIN bounds b
  WHERE p.organization_id=$1 AND p.location_id=$2 AND p.order_id IS NOT NULL
    AND p.created_at >= b.start_at AND p.created_at < b.end_at
    AND ($5='' OR CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END=$5)
  UNION ALL
  SELECT (pr.created_at AT TIME ZONE b.timezone)::date,
    CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END,
    p.method, 0, pr.amount, 0, 0
  FROM payment_refunds pr
  JOIN payments p ON p.id=pr.payment_id AND p.organization_id=pr.organization_id AND p.location_id=pr.location_id
  JOIN orders o ON o.id=p.order_id AND o.organization_id=p.organization_id AND o.location_id=p.location_id
  CROSS JOIN bounds b
  WHERE pr.organization_id=$1 AND pr.location_id=$2 AND p.order_id IS NOT NULL
    AND pr.created_at >= b.start_at AND pr.created_at < b.end_at
    AND ($5='' OR CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END=$5)
  UNION ALL
  SELECT (t.created_at AT TIME ZONE b.timezone)::date,
    CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END,
    t.method, 0, 0, t.amount, 0
  FROM payment_tips t
  JOIN orders o ON o.id=t.order_id AND o.organization_id=t.organization_id AND o.location_id=t.location_id
  CROSS JOIN bounds b
  WHERE t.organization_id=$1 AND t.location_id=$2
    AND t.created_at >= b.start_at AND t.created_at < b.end_at
    AND ($5='' OR CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END=$5)
),
flow AS MATERIALIZED (
  SELECT GROUPING(day,channel,method) AS level, day, channel, method,
    COALESCE(sum(gross),0) AS gross, COALESCE(sum(refunds),0) AS refunds,
    COALESCE(sum(tips),0) AS tips, COALESCE(sum(transactions),0)::int AS transactions
  FROM movements
  GROUP BY GROUPING SETS ((),(day),(channel),(method))
),
settled AS MATERIALIZED (
  SELECT GROUPING(day,channel) AS level, day, channel, count(*)::int AS orders,
    COALESCE(sum(total),0) AS total, COALESCE(sum(delivery_fee),0) AS delivery_fees
  FROM (
    SELECT po.*, (po.last_paid_at AT TIME ZONE b.timezone)::date AS day
    FROM paid_orders po CROSS JOIN bounds b
  ) dated
  GROUP BY GROUPING SETS ((),(day),(channel))
)
SELECT jsonb_build_object(
  'summary', (SELECT jsonb_build_object(
    'salesNet', round(f.gross-f.refunds,2)::text,
    'grossCollected', round(f.gross,2)::text, 'refundsTotal', round(f.refunds,2)::text,
    'tipsTotal', round(f.tips,2)::text, 'deliveryFees', round(s.delivery_fees,2)::text,
    'paidOrders', s.orders,
    'averageTicket', CASE WHEN s.orders>0 THEN round(s.total/s.orders,2)::text ELSE '0' END
  ) FROM flow f CROSS JOIN settled s WHERE f.level=7 AND s.level=3),
  'byDay', COALESCE((SELECT jsonb_agg(jsonb_build_object(
    'date', to_char(COALESCE(f.day,s.day),'YYYY-MM-DD'), 'orders', COALESCE(s.orders,0),
    'grossCollected', round(COALESCE(f.gross,0),2)::text,
    'refunds', round(COALESCE(f.refunds,0),2)::text,
    'salesNet', round(COALESCE(f.gross,0)-COALESCE(f.refunds,0),2)::text,
    'tips', round(COALESCE(f.tips,0),2)::text,
    'averageTicket', CASE WHEN COALESCE(s.orders,0)>0 THEN round(s.total/s.orders,2)::text ELSE '0' END
  ) ORDER BY COALESCE(f.day,s.day) DESC)
  FROM (SELECT * FROM flow WHERE level=3) f
  FULL JOIN (SELECT * FROM settled WHERE level=1) s ON s.day=f.day
  WHERE COALESCE(f.gross,0)<>0 OR COALESCE(f.refunds,0)<>0 OR COALESCE(f.tips,0)<>0 OR COALESCE(s.orders,0)>0), '[]'::jsonb),
  'byChannel', COALESCE((SELECT jsonb_agg(jsonb_build_object(
    'value', COALESCE(f.channel,s.channel), 'orders', COALESCE(s.orders,0),
    'salesNet', round(COALESCE(f.gross,0)-COALESCE(f.refunds,0),2)::text,
    'averageTicket', CASE WHEN COALESCE(s.orders,0)>0 THEN round(s.total/s.orders,2)::text ELSE '0' END
  ) ORDER BY COALESCE(f.gross,0)-COALESCE(f.refunds,0) DESC, COALESCE(f.channel,s.channel))
  FROM (SELECT * FROM flow WHERE level=5) f
  FULL JOIN (SELECT * FROM settled WHERE level=2) s ON s.channel=f.channel
  WHERE COALESCE(f.gross,0)-COALESCE(f.refunds,0)<>0 OR COALESCE(s.orders,0)>0), '[]'::jsonb),
  'byPaymentMethod', COALESCE((SELECT jsonb_agg(jsonb_build_object(
    'code', f.method, 'name', COALESCE(pm.name,f.method),
    'affectsCash', COALESCE(pm.affects_cash,f.method='cash'), 'transactions', f.transactions,
    'grossCollected', round(f.gross,2)::text, 'refunds', round(f.refunds,2)::text,
    'netAmount', round(f.gross-f.refunds,2)::text, 'tips', round(f.tips,2)::text
  ) ORDER BY f.gross-f.refunds DESC, COALESCE(pm.name,f.method))
  FROM flow f LEFT JOIN payment_methods pm ON pm.organization_id=$1 AND pm.code=f.method
  WHERE f.level=6), '[]'::jsonb)
)`

func (r *Repository) SalesReport(ctx context.Context, s scope, meta domain.ReportMeta, labels map[string]string) (domain.SalesReport, error) {
	tx := database.ExecutorFor(ctx, r.pool)
	var out domain.SalesReport
	if _, err := tx.Exec(ctx, `SET LOCAL statement_timeout = '8s'`); err != nil {
		return out, err
	}
	var raw []byte
	if err := tx.QueryRow(ctx, salesReportSQL, s.OrganizationID, s.LocationID, meta.From, meta.To, meta.Channel).Scan(&raw); err != nil {
		return out, err
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return out, err
	}
	var channelTotal, methodTotal float64
	for i := range out.ByChannel {
		row := &out.ByChannel[i]
		row.Label = labels[row.Value]
		if row.Label == "" {
			row.Label = row.Value
		}
		if v := parseAmount(row.SalesNet); v > 0 {
			channelTotal += v
		}
	}
	for _, row := range out.ByPaymentMethod {
		if v := parseAmount(row.NetAmount); v > 0 {
			methodTotal += v
		}
	}
	for i := range out.ByChannel {
		out.ByChannel[i].SharePercent = sharePercent(parseAmount(out.ByChannel[i].SalesNet), channelTotal)
	}
	for i := range out.ByPaymentMethod {
		out.ByPaymentMethod[i].SharePercent = sharePercent(parseAmount(out.ByPaymentMethod[i].NetAmount), methodTotal)
	}
	return out, nil
}
