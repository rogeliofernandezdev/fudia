package postgres

import (
	"context"
	"encoding/json"
	"math"
	"strconv"

	"github.com/foods-platform/foods-backend/internal/modules/reporting/domain"
	"github.com/foods-platform/foods-backend/internal/platform/database"
)

const productsReportSQL = `WITH ` + reportWindowBoundsSQL + `,
` + reportPaidOrdersSQL + `,
lines AS MATERIALIZED (
  SELECT COALESCE(oi.product_id::text,'') AS product_id, oi.name,
    COALESCE(mc.name,'Sin categoría') AS category_name, oi.order_id, oi.qty,
    oi.qty * oi.unit_price-COALESCE((SELECT sum(bi.amount) FROM order_benefit_items bi JOIN order_benefits b ON b.id=bi.benefit_id AND b.organization_id=bi.organization_id WHERE bi.order_item_id=oi.id AND bi.organization_id=oi.organization_id AND b.voided_at IS NULL),0) AS revenue
  FROM order_items oi JOIN paid_orders po ON po.id=oi.order_id
  LEFT JOIN products pr ON pr.id=oi.product_id AND pr.organization_id=oi.organization_id
  LEFT JOIN menu_categories mc ON mc.id=pr.category_id AND mc.organization_id=pr.organization_id
  -- La garantía de reserva retenida no es un producto (igual que Rentabilidad).
  WHERE oi.organization_id=$1 AND oi.item_type IN ('product','combo')
),
products_ranked AS (
  SELECT product_id, name, category_name, sum(qty) AS quantity, sum(revenue) AS revenue,
    count(DISTINCT order_id)::int AS orders
  FROM lines GROUP BY product_id,name,category_name
  ORDER BY sum(revenue) DESC,sum(qty) DESC,name LIMIT 200
),
categories_ranked AS (
  SELECT category_name, count(DISTINCT name)::int AS products_count,
    sum(qty) AS quantity, sum(revenue) AS revenue
  FROM lines GROUP BY category_name
)
SELECT
  COALESCE((SELECT jsonb_agg(jsonb_build_object(
    'productId', product_id, 'name', name, 'categoryName', category_name,
    'quantity', quantity::text, 'revenue', round(revenue,2)::text, 'orders', orders,
    'averagePrice', CASE WHEN quantity>0 THEN round(revenue/quantity,2)::text ELSE '0' END
  ) ORDER BY revenue DESC,quantity DESC,name) FROM products_ranked),'[]'::jsonb),
  COALESCE((SELECT jsonb_agg(jsonb_build_object(
    'categoryName', category_name, 'productsCount', products_count,
    'quantity', quantity::text, 'revenue', round(revenue,2)::text
  ) ORDER BY revenue DESC,category_name) FROM categories_ranked),'[]'::jsonb)
`

func (r *Repository) ProductsReport(ctx context.Context, s scope, meta domain.ReportMeta) (domain.ProductsReport, error) {
	tx := database.ExecutorFor(ctx, r.pool)
	var out domain.ProductsReport
	if _, err := tx.Exec(ctx, `SET LOCAL statement_timeout = '8s'`); err != nil {
		return out, err
	}
	var products, categories []byte
	if err := tx.QueryRow(ctx, productsReportSQL, s.OrganizationID, s.LocationID, meta.From, meta.To, meta.Channel).Scan(&products, &categories); err != nil {
		return out, err
	}
	if err := json.Unmarshal(products, &out.Products); err != nil {
		return out, err
	}
	if err := json.Unmarshal(categories, &out.Categories); err != nil {
		return out, err
	}
	var totalRev, totalQty, categoryTotal float64
	for _, row := range out.Products {
		totalRev += parseAmount(row.Revenue)
		totalQty += parseAmount(row.Quantity)
	}
	for _, row := range out.Categories {
		categoryTotal += parseAmount(row.Revenue)
	}
	for i := range out.Products {
		out.Products[i].SharePercent = sharePercent(parseAmount(out.Products[i].Revenue), totalRev)
	}
	for i := range out.Categories {
		out.Categories[i].SharePercent = sharePercent(parseAmount(out.Categories[i].Revenue), categoryTotal)
	}
	out.Summary = domain.ProductsReportSummary{
		TotalUnits:       strconv.FormatFloat(math.Round(totalQty*1000)/1000, 'f', -1, 64),
		TotalRevenue:     strconv.FormatFloat(math.Round(totalRev*100)/100, 'f', 2, 64),
		DistinctProducts: len(out.Products), DistinctCategories: len(out.Categories),
	}
	return out, nil
}
