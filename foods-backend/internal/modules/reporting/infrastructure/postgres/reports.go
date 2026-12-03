package postgres

import (
	"context"
	"github.com/foods-platform/foods-backend/internal/modules/reporting/application"
	"github.com/foods-platform/foods-backend/internal/modules/reporting/domain"
	"github.com/foods-platform/foods-backend/internal/platform/database"
	"math"
	"strconv"
	"time"
)

var _ application.ReportsRepository = (*Repository)(nil)

func parseAmount(raw string) float64 {
	v, err := strconv.ParseFloat(raw, 64)
	if err != nil || math.IsNaN(v) || math.IsInf(v, 0) {
		return 0
	}
	return v
}

func sharePercent(part, total float64) float64 {
	if total <= 0 || part <= 0 {
		return 0
	}
	return math.Round((part/total)*1000) / 10
}

func (r *Repository) ReportCapabilities(ctx context.Context, s scope) (domain.ReportCapabilities, error) {
	tx := database.ExecutorFor(ctx, r.pool)
	caps := domain.ReportCapabilities{Modules: map[string]bool{}}
	if err := tx.QueryRow(ctx, `SELECT platform_admin FROM users WHERE id=$1 AND active`, s.UserID).Scan(&caps.PlatformAdmin); err != nil {
		return caps, err
	}
	if caps.PlatformAdmin {
		caps.CashExpectedVisible = true
		caps.OrdersRead = true
		caps.MenuRead = true
		caps.CashRead = true
		caps.ExpensesRead = true
		caps.InventoryRead = true
		caps.PurchasesRead = true
		caps.CustomersRead = true
		return caps, nil
	}
	rows, err := tx.Query(ctx, `
		SELECT DISTINCT perm
		FROM user_roles ur
		JOIN roles ro ON ro.id=ur.role_id
		JOIN users u ON u.id=ur.user_id AND u.organization_id=ro.organization_id AND u.active
		JOIN locations l ON l.id=$2 AND l.organization_id=ro.organization_id AND l.active
		CROSS JOIN LATERAL unnest(ro.permissions) AS perm
		WHERE ur.user_id=$1
		  AND ro.organization_id=$3
		  AND ro.active
		  AND (ur.location_id=l.id OR ro.system_key='administrator')
	`, s.UserID, s.LocationID, s.OrganizationID)
	if err != nil {
		return caps, err
	}
	for rows.Next() {
		var p string
		if err := rows.Scan(&p); err != nil {
			rows.Close()
			return caps, err
		}
		switch p {
		case "*":
			caps.CashExpectedVisible = true
			caps.OrdersRead = true
			caps.MenuRead = true
			caps.CashRead = true
			caps.ExpensesRead = true
			caps.InventoryRead = true
			caps.PurchasesRead = true
			caps.CustomersRead = true
		case "cash.expected.read":
			caps.CashExpectedVisible = true
		case "orders.read":
			caps.OrdersRead = true
		case "menu.read":
			caps.MenuRead = true
		case "cash.read":
			caps.CashRead = true
		case "expenses.read":
			caps.ExpensesRead = true
		case "inventory.read":
			caps.InventoryRead = true
		case "purchases.read":
			caps.PurchasesRead = true
		case "customers.read":
			caps.CustomersRead = true
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return caps, err
	}
	modRows, err := tx.Query(ctx, `SELECT module_key FROM organization_modules WHERE organization_id=$1 AND active`, s.OrganizationID)
	if err != nil {
		return caps, err
	}
	for modRows.Next() {
		var key string
		if err := modRows.Scan(&key); err != nil {
			modRows.Close()
			return caps, err
		}
		caps.Modules[key] = true
	}
	modRows.Close()
	return caps, modRows.Err()
}

func (r *Repository) ReportMeta(ctx context.Context, s scope, filter domain.ReportFilter) (domain.ReportMeta, error) {
	tx := database.ExecutorFor(ctx, r.pool)
	meta := domain.ReportMeta{
		ReportKey:   filter.Key,
		Channel:     filter.Channel,
		GeneratedAt: time.Now().UTC().Format(time.RFC3339),
	}
	var defaultFrom, defaultTo string
	err := tx.QueryRow(ctx, `
		SELECT COALESCE(NULLIF(o.trade_name,''),o.legal_name),
		       l.name,
		       l.timezone,
		       fp.country_code,
		       fp.currency,
		       fp.currency_symbol,
		       fp.currency_position,
		       fp.currency_decimals,
		       to_char((now() AT TIME ZONE l.timezone)::date - 6,'YYYY-MM-DD'),
		       to_char((now() AT TIME ZONE l.timezone)::date,'YYYY-MM-DD')
		FROM locations l
		JOIN organizations o ON o.id=l.organization_id
		JOIN organization_fiscal_profiles fp ON fp.id=l.fiscal_profile_id AND fp.organization_id=l.organization_id
		WHERE l.id=$2 AND l.organization_id=$1
	`, s.OrganizationID, s.LocationID).Scan(
		&meta.OrganizationName,
		&meta.LocationName,
		&meta.Timezone,
		&meta.Country,
		&meta.Currency,
		&meta.CurrencySymbol,
		&meta.CurrencyPosition,
		&meta.CurrencyDecimals,
		&defaultFrom,
		&defaultTo,
	)
	if err != nil {
		return meta, err
	}
	meta.From = filter.From
	meta.To = filter.To
	if meta.From == "" && meta.To == "" {
		meta.From = defaultFrom
		meta.To = defaultTo
	} else if meta.From == "" {
		meta.From = meta.To
	} else if meta.To == "" {
		meta.To = meta.From
	}
	return meta, nil
}

const reportWindowBoundsSQL = `
	bounds AS (
	  SELECT
	    ($3::date::timestamp AT TIME ZONE l.timezone) AS start_at,
	    (($4::date + 1)::timestamp AT TIME ZONE l.timezone) AS end_at,
	    l.timezone
	  FROM locations l
	  WHERE l.organization_id=$1 AND l.id=$2
	)
`

const reportPaidOrdersSQL = `
	paid_orders AS MATERIALIZED (
	  SELECT
	    o.id,
	    o.code,
	    CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END AS channel,
	    o.total,
	    o.delivery_fee,
	    o.customer_id,
	    COALESCE(o.waiter_id,o.created_by) AS staff_id,
	    pay.last_paid_at
	  FROM orders o
	  CROSS JOIN bounds b
	  JOIN LATERAL (
	    SELECT max(p.created_at) AS last_paid_at
	    FROM payments p
	    WHERE p.order_id=o.id AND p.organization_id=o.organization_id AND p.location_id=o.location_id
	  ) pay ON true
	  WHERE o.organization_id=$1 AND o.location_id=$2
	    AND o.status<>'cancelado'
	    AND o.paid_amount >= o.total
	    AND pay.last_paid_at >= b.start_at AND pay.last_paid_at < b.end_at
	    AND ($5='' OR CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END = $5)
	)
`

func (r *Repository) SalesReport(ctx context.Context, s scope, meta domain.ReportMeta, labels map[string]string) (domain.SalesReport, error) {
	tx := database.ExecutorFor(ctx, r.pool)
	out := domain.SalesReport{
		ByDay:           []domain.SalesDayRow{},
		ByChannel:       []domain.SalesChannelRow{},
		ByPaymentMethod: []domain.SalesPaymentMethodRow{},
	}
	if _, err := tx.Exec(ctx, `SET LOCAL statement_timeout = '8s'`); err != nil {
		return out, err
	}
	// Summary
	err := tx.QueryRow(ctx, `
		WITH `+reportWindowBoundsSQL+`,
		pay AS (
		  SELECT p.amount,p.order_id
		  FROM payments p
		  JOIN orders o ON o.id=p.order_id AND o.organization_id=p.organization_id
		  CROSS JOIN bounds b
		  WHERE p.organization_id=$1 AND p.location_id=$2 AND p.order_id IS NOT NULL
		    AND p.created_at >= b.start_at AND p.created_at < b.end_at
		    AND ($5='' OR CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END = $5)
		),
		ref AS (
		  SELECT pr.amount
		  FROM payment_refunds pr
		  JOIN payments p ON p.id=pr.payment_id AND p.organization_id=pr.organization_id AND p.location_id=pr.location_id
		  JOIN orders o ON o.id=p.order_id AND o.organization_id=p.organization_id
		  CROSS JOIN bounds b
		  WHERE pr.organization_id=$1 AND pr.location_id=$2 AND p.order_id IS NOT NULL
		    AND pr.created_at >= b.start_at AND pr.created_at < b.end_at
		    AND ($5='' OR CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END = $5)
		),
		tips AS (
		  SELECT COALESCE(sum(t.amount),0) AS total
		  FROM payment_tips t
		  JOIN orders o ON o.id=t.order_id AND o.organization_id=t.organization_id
		  CROSS JOIN bounds b
		  WHERE t.organization_id=$1 AND t.location_id=$2
		    AND t.created_at >= b.start_at AND t.created_at < b.end_at
		    AND ($5='' OR CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END = $5)
		),
		`+reportPaidOrdersSQL+`
		SELECT
		  round(COALESCE((SELECT sum(amount) FROM pay),0) - COALESCE((SELECT sum(amount) FROM ref),0),2)::text,
		  round(COALESCE((SELECT sum(amount) FROM pay),0),2)::text,
		  round(COALESCE((SELECT sum(amount) FROM ref),0),2)::text,
		  round((SELECT total FROM tips),2)::text,
		  round(COALESCE((SELECT sum(delivery_fee) FROM paid_orders),0),2)::text,
		  (SELECT count(*)::int FROM paid_orders),
		  CASE WHEN (SELECT count(*) FROM paid_orders)>0
		    THEN round((SELECT sum(total) FROM paid_orders)/(SELECT count(*) FROM paid_orders),2)::text
		    ELSE '0'
		  END
	`, s.OrganizationID, s.LocationID, meta.From, meta.To, meta.Channel).Scan(
		&out.Summary.SalesNet,
		&out.Summary.GrossCollected,
		&out.Summary.RefundsTotal,
		&out.Summary.TipsTotal,
		&out.Summary.DeliveryFees,
		&out.Summary.PaidOrders,
		&out.Summary.AverageTicket,
	)
	if err != nil {
		return out, err
	}

	// By day
	dayRows, err := tx.Query(ctx, `
		WITH `+reportWindowBoundsSQL+`,
		days AS (
		  SELECT d::date AS day
		  FROM generate_series($3::date,$4::date,interval '1 day') AS d
		),
		pay AS (
		  SELECT (p.created_at AT TIME ZONE b.timezone)::date AS day, sum(p.amount) AS gross
		  FROM payments p
		  JOIN orders o ON o.id=p.order_id AND o.organization_id=p.organization_id
		  CROSS JOIN bounds b
		  WHERE p.organization_id=$1 AND p.location_id=$2 AND p.order_id IS NOT NULL
		    AND p.created_at >= b.start_at AND p.created_at < b.end_at
		    AND ($5='' OR CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END = $5)
		  GROUP BY 1
		),
		ref AS (
		  SELECT (pr.created_at AT TIME ZONE b.timezone)::date AS day, sum(pr.amount) AS refunds
		  FROM payment_refunds pr
		  JOIN payments p ON p.id=pr.payment_id AND p.organization_id=pr.organization_id AND p.location_id=pr.location_id
		  JOIN orders o ON o.id=p.order_id AND o.organization_id=p.organization_id
		  CROSS JOIN bounds b
		  WHERE pr.organization_id=$1 AND pr.location_id=$2 AND p.order_id IS NOT NULL
		    AND pr.created_at >= b.start_at AND pr.created_at < b.end_at
		    AND ($5='' OR CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END = $5)
		  GROUP BY 1
		),
		tips AS (
		  SELECT (t.created_at AT TIME ZONE b.timezone)::date AS day, sum(t.amount) AS tips
		  FROM payment_tips t
		  JOIN orders o ON o.id=t.order_id AND o.organization_id=t.organization_id
		  CROSS JOIN bounds b
		  WHERE t.organization_id=$1 AND t.location_id=$2
		    AND t.created_at >= b.start_at AND t.created_at < b.end_at
		    AND ($5='' OR CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END = $5)
		  GROUP BY 1
		),
		`+reportPaidOrdersSQL+`,
		po_day AS (
		  SELECT (po.last_paid_at AT TIME ZONE b.timezone)::date AS day, count(*)::int AS orders, sum(po.total) AS order_total
		  FROM paid_orders po CROSS JOIN bounds b
		  GROUP BY 1
		)
		SELECT
		  to_char(days.day,'YYYY-MM-DD'),
		  COALESCE(po_day.orders,0),
		  round(COALESCE(pay.gross,0),2)::text,
		  round(COALESCE(ref.refunds,0),2)::text,
		  round(COALESCE(pay.gross,0)-COALESCE(ref.refunds,0),2)::text,
		  round(COALESCE(tips.tips,0),2)::text,
		  CASE WHEN COALESCE(po_day.orders,0)>0 THEN round(po_day.order_total/po_day.orders,2)::text ELSE '0' END
		FROM days
		LEFT JOIN pay ON pay.day=days.day
		LEFT JOIN ref ON ref.day=days.day
		LEFT JOIN tips ON tips.day=days.day
		LEFT JOIN po_day ON po_day.day=days.day
		WHERE COALESCE(pay.gross,0)<>0 OR COALESCE(ref.refunds,0)<>0 OR COALESCE(po_day.orders,0)>0 OR COALESCE(tips.tips,0)<>0
		ORDER BY days.day DESC
	`, s.OrganizationID, s.LocationID, meta.From, meta.To, meta.Channel)
	if err != nil {
		return out, err
	}
	for dayRows.Next() {
		var row domain.SalesDayRow
		if err := dayRows.Scan(&row.Date, &row.Orders, &row.GrossCollected, &row.Refunds, &row.SalesNet, &row.Tips, &row.AverageTicket); err != nil {
			dayRows.Close()
			return out, err
		}
		out.ByDay = append(out.ByDay, row)
	}
	dayRows.Close()
	if err := dayRows.Err(); err != nil {
		return out, err
	}

	// By channel
	chRows, err := tx.Query(ctx, `
		WITH `+reportWindowBoundsSQL+`,
		moves AS (
		  SELECT CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END AS channel, p.amount AS net
		  FROM payments p
		  JOIN orders o ON o.id=p.order_id AND o.organization_id=p.organization_id
		  CROSS JOIN bounds b
		  WHERE p.organization_id=$1 AND p.location_id=$2 AND p.order_id IS NOT NULL
		    AND p.created_at >= b.start_at AND p.created_at < b.end_at
		    AND ($5='' OR CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END = $5)
		  UNION ALL
		  SELECT CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END AS channel, -pr.amount AS net
		  FROM payment_refunds pr
		  JOIN payments p ON p.id=pr.payment_id AND p.organization_id=pr.organization_id AND p.location_id=pr.location_id
		  JOIN orders o ON o.id=p.order_id AND o.organization_id=p.organization_id
		  CROSS JOIN bounds b
		  WHERE pr.organization_id=$1 AND pr.location_id=$2 AND p.order_id IS NOT NULL
		    AND pr.created_at >= b.start_at AND pr.created_at < b.end_at
		    AND ($5='' OR CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END = $5)
		),
		ch_net AS (
		  SELECT channel, sum(net) AS net FROM moves GROUP BY 1
		),
		`+reportPaidOrdersSQL+`,
		ch_orders AS (
		  SELECT channel, count(*)::int AS orders, sum(total) AS total FROM paid_orders GROUP BY 1
		)
		SELECT
		  COALESCE(n.channel,o.channel) AS ch,
		  COALESCE(o.orders,0),
		  round(COALESCE(n.net,0),2)::text,
		  CASE WHEN COALESCE(o.orders,0)>0 THEN round(o.total/o.orders,2)::text ELSE '0' END
		FROM ch_net n
		FULL OUTER JOIN ch_orders o ON o.channel=n.channel
		WHERE COALESCE(n.net,0)<>0 OR COALESCE(o.orders,0)>0
		ORDER BY COALESCE(n.net,0) DESC, 1
	`, s.OrganizationID, s.LocationID, meta.From, meta.To, meta.Channel)
	if err != nil {
		return out, err
	}
	var chTotal float64
	for chRows.Next() {
		var row domain.SalesChannelRow
		if err := chRows.Scan(&row.Value, &row.Orders, &row.SalesNet, &row.AverageTicket); err != nil {
			chRows.Close()
			return out, err
		}
		if lbl := labels[row.Value]; lbl != "" {
			row.Label = lbl
		} else {
			row.Label = row.Value
		}
		if v := parseAmount(row.SalesNet); v > 0 {
			chTotal += v
		}
		out.ByChannel = append(out.ByChannel, row)
	}
	chRows.Close()
	if err := chRows.Err(); err != nil {
		return out, err
	}
	for i := range out.ByChannel {
		out.ByChannel[i].SharePercent = sharePercent(parseAmount(out.ByChannel[i].SalesNet), chTotal)
	}

	// By payment method
	pmRows, err := tx.Query(ctx, `
		WITH `+reportWindowBoundsSQL+`,
		pay AS (
		  SELECT p.method, count(*)::int AS tx_count, sum(p.amount) AS gross
		  FROM payments p
		  JOIN orders o ON o.id=p.order_id AND o.organization_id=p.organization_id
		  CROSS JOIN bounds b
		  WHERE p.organization_id=$1 AND p.location_id=$2 AND p.order_id IS NOT NULL
		    AND p.created_at >= b.start_at AND p.created_at < b.end_at
		    AND ($5='' OR CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END = $5)
		  GROUP BY 1
		),
		ref AS (
		  SELECT p.method, sum(pr.amount) AS refunds
		  FROM payment_refunds pr
		  JOIN payments p ON p.id=pr.payment_id AND p.organization_id=pr.organization_id AND p.location_id=pr.location_id
		  JOIN orders o ON o.id=p.order_id AND o.organization_id=p.organization_id
		  CROSS JOIN bounds b
		  WHERE pr.organization_id=$1 AND pr.location_id=$2 AND p.order_id IS NOT NULL
		    AND pr.created_at >= b.start_at AND pr.created_at < b.end_at
		    AND ($5='' OR CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END = $5)
		  GROUP BY 1
		),
		tips AS (
		  SELECT t.method, sum(t.amount) AS tips
		  FROM payment_tips t
		  JOIN orders o ON o.id=t.order_id AND o.organization_id=t.organization_id
		  CROSS JOIN bounds b
		  WHERE t.organization_id=$1 AND t.location_id=$2
		    AND t.created_at >= b.start_at AND t.created_at < b.end_at
		    AND ($5='' OR CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END = $5)
		  GROUP BY 1
		),
		codes AS (
		  SELECT method FROM pay UNION SELECT method FROM ref UNION SELECT method FROM tips
		)
		SELECT
		  c.method,
		  COALESCE(pm.name,c.method),
		  COALESCE(pm.affects_cash,c.method='cash'),
		  COALESCE(pay.tx_count,0),
		  round(COALESCE(pay.gross,0),2)::text,
		  round(COALESCE(ref.refunds,0),2)::text,
		  round(COALESCE(pay.gross,0)-COALESCE(ref.refunds,0),2)::text,
		  round(COALESCE(tips.tips,0),2)::text
		FROM codes c
		LEFT JOIN payment_methods pm ON pm.organization_id=$1 AND pm.code=c.method
		LEFT JOIN pay ON pay.method=c.method
		LEFT JOIN ref ON ref.method=c.method
		LEFT JOIN tips ON tips.method=c.method
		ORDER BY (COALESCE(pay.gross,0)-COALESCE(ref.refunds,0)) DESC, COALESCE(pm.name,c.method)
	`, s.OrganizationID, s.LocationID, meta.From, meta.To, meta.Channel)
	if err != nil {
		return out, err
	}
	var pmTotal float64
	for pmRows.Next() {
		var row domain.SalesPaymentMethodRow
		if err := pmRows.Scan(&row.Code, &row.Name, &row.AffectsCash, &row.Transactions, &row.GrossCollected, &row.Refunds, &row.NetAmount, &row.Tips); err != nil {
			pmRows.Close()
			return out, err
		}
		if v := parseAmount(row.NetAmount); v > 0 {
			pmTotal += v
		}
		out.ByPaymentMethod = append(out.ByPaymentMethod, row)
	}
	pmRows.Close()
	if err := pmRows.Err(); err != nil {
		return out, err
	}
	for i := range out.ByPaymentMethod {
		out.ByPaymentMethod[i].SharePercent = sharePercent(parseAmount(out.ByPaymentMethod[i].NetAmount), pmTotal)
	}
	return out, nil
}

func (r *Repository) ProductsReport(ctx context.Context, s scope, meta domain.ReportMeta) (domain.ProductsReport, error) {
	tx := database.ExecutorFor(ctx, r.pool)
	out := domain.ProductsReport{
		Products:   []domain.ProductRankingRow{},
		Categories: []domain.CategoryRankingRow{},
	}
	if _, err := tx.Exec(ctx, `SET LOCAL statement_timeout = '8s'`); err != nil {
		return out, err
	}
	prodRows, err := tx.Query(ctx, `
		WITH `+reportWindowBoundsSQL+`,
		`+reportPaidOrdersSQL+`
		SELECT
		  COALESCE(oi.product_id::text,''),
		  oi.name,
		  COALESCE(mc.name,'Sin categoría'),
		  sum(oi.qty)::text,
		  round(sum(oi.qty * oi.unit_price),2)::text,
		  count(DISTINCT oi.order_id)::int,
		  CASE WHEN sum(oi.qty)>0 THEN round(sum(oi.qty * oi.unit_price)/sum(oi.qty),2)::text ELSE '0' END
		FROM order_items oi
		JOIN paid_orders po ON po.id=oi.order_id
		LEFT JOIN products pr ON pr.id=oi.product_id AND pr.organization_id=oi.organization_id
		LEFT JOIN menu_categories mc ON mc.id=pr.category_id AND mc.organization_id=pr.organization_id
		WHERE oi.organization_id=$1
		GROUP BY COALESCE(oi.product_id::text,''), oi.name, COALESCE(mc.name,'Sin categoría')
		ORDER BY sum(oi.qty * oi.unit_price) DESC, sum(oi.qty) DESC, oi.name
		LIMIT 200
	`, s.OrganizationID, s.LocationID, meta.From, meta.To, meta.Channel)
	if err != nil {
		return out, err
	}
	var totalRev, totalQty float64
	for prodRows.Next() {
		var row domain.ProductRankingRow
		if err := prodRows.Scan(&row.ProductID, &row.Name, &row.CategoryName, &row.Quantity, &row.Revenue, &row.Orders, &row.AveragePrice); err != nil {
			prodRows.Close()
			return out, err
		}
		totalRev += parseAmount(row.Revenue)
		totalQty += parseAmount(row.Quantity)
		out.Products = append(out.Products, row)
	}
	prodRows.Close()
	if err := prodRows.Err(); err != nil {
		return out, err
	}
	for i := range out.Products {
		out.Products[i].SharePercent = sharePercent(parseAmount(out.Products[i].Revenue), totalRev)
	}

	catRows, err := tx.Query(ctx, `
		WITH `+reportWindowBoundsSQL+`,
		`+reportPaidOrdersSQL+`
		SELECT
		  COALESCE(mc.name,'Sin categoría'),
		  count(DISTINCT oi.name)::int,
		  sum(oi.qty)::text,
		  round(sum(oi.qty * oi.unit_price),2)::text
		FROM order_items oi
		JOIN paid_orders po ON po.id=oi.order_id
		LEFT JOIN products pr ON pr.id=oi.product_id AND pr.organization_id=oi.organization_id
		LEFT JOIN menu_categories mc ON mc.id=pr.category_id AND mc.organization_id=pr.organization_id
		WHERE oi.organization_id=$1
		GROUP BY COALESCE(mc.name,'Sin categoría')
		ORDER BY sum(oi.qty * oi.unit_price) DESC, 1
	`, s.OrganizationID, s.LocationID, meta.From, meta.To, meta.Channel)
	if err != nil {
		return out, err
	}
	var catTotal float64
	for catRows.Next() {
		var row domain.CategoryRankingRow
		if err := catRows.Scan(&row.CategoryName, &row.ProductsCount, &row.Quantity, &row.Revenue); err != nil {
			catRows.Close()
			return out, err
		}
		catTotal += parseAmount(row.Revenue)
		out.Categories = append(out.Categories, row)
	}
	catRows.Close()
	if err := catRows.Err(); err != nil {
		return out, err
	}
	for i := range out.Categories {
		out.Categories[i].SharePercent = sharePercent(parseAmount(out.Categories[i].Revenue), catTotal)
	}
	out.Summary = domain.ProductsReportSummary{
		TotalUnits:         strconv.FormatFloat(math.Round(totalQty*1000)/1000, 'f', -1, 64),
		TotalRevenue:       strconv.FormatFloat(math.Round(totalRev*100)/100, 'f', 2, 64),
		DistinctProducts:   len(out.Products),
		DistinctCategories: len(out.Categories),
	}
	return out, nil
}

func (r *Repository) WaitersReport(ctx context.Context, s scope, meta domain.ReportMeta) (domain.WaitersReport, error) {
	tx := database.ExecutorFor(ctx, r.pool)
	out := domain.WaitersReport{Items: []domain.WaiterPerformanceRow{}}
	if _, err := tx.Exec(ctx, `SET LOCAL statement_timeout = '8s'`); err != nil {
		return out, err
	}
	rows, err := tx.Query(ctx, `
		WITH `+reportWindowBoundsSQL+`,
		`+reportPaidOrdersSQL+`,
		paid_by_staff AS (
		  SELECT staff_id, count(*)::int AS orders, sum(total) AS sales
		  FROM paid_orders
		  GROUP BY staff_id
		),
		tips_by_staff AS (
		  SELECT COALESCE(o.waiter_id,o.created_by) AS staff_id, sum(t.amount) AS tips
		  FROM payment_tips t
		  JOIN orders o ON o.id=t.order_id AND o.organization_id=t.organization_id
		  CROSS JOIN bounds b
		  WHERE t.organization_id=$1 AND t.location_id=$2
		    AND t.created_at >= b.start_at AND t.created_at < b.end_at
		    AND ($5='' OR CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END = $5)
		  GROUP BY 1
		),
		cancelled_by_staff AS (
		  SELECT COALESCE(o.waiter_id,o.created_by) AS staff_id, count(*)::int AS cancelled
		  FROM orders o CROSS JOIN bounds b
		  WHERE o.organization_id=$1 AND o.location_id=$2 AND o.status='cancelado'
		    AND o.updated_at >= b.start_at AND o.updated_at < b.end_at
		    AND ($5='' OR CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END = $5)
		  GROUP BY 1
		),
		staff_ids AS (
		  SELECT staff_id FROM paid_by_staff
		  UNION SELECT staff_id FROM tips_by_staff
		  UNION SELECT staff_id FROM cancelled_by_staff
		)
		SELECT
		  COALESCE(si.staff_id::text,''),
		  COALESCE(u.full_name,'Sin asignar'),
		  COALESCE(p.orders,0),
		  round(COALESCE(p.sales,0),2)::text,
		  CASE WHEN COALESCE(p.orders,0)>0 THEN round(p.sales/p.orders,2)::text ELSE '0' END,
		  round(COALESCE(t.tips,0),2)::text,
		  COALESCE(c.cancelled,0)
		FROM staff_ids si
		LEFT JOIN users u ON u.id=si.staff_id AND u.organization_id=$1
		LEFT JOIN paid_by_staff p ON p.staff_id IS NOT DISTINCT FROM si.staff_id
		LEFT JOIN tips_by_staff t ON t.staff_id IS NOT DISTINCT FROM si.staff_id
		LEFT JOIN cancelled_by_staff c ON c.staff_id IS NOT DISTINCT FROM si.staff_id
		ORDER BY COALESCE(p.sales,0) DESC, COALESCE(p.orders,0) DESC, 2
	`, s.OrganizationID, s.LocationID, meta.From, meta.To, meta.Channel)
	if err != nil {
		return out, err
	}
	var totalSales, totalTips float64
	var totalOrders int
	for rows.Next() {
		var row domain.WaiterPerformanceRow
		if err := rows.Scan(&row.UserID, &row.Name, &row.Orders, &row.SalesNet, &row.AverageTicket, &row.Tips, &row.CancelledOrders); err != nil {
			rows.Close()
			return out, err
		}
		totalSales += parseAmount(row.SalesNet)
		totalTips += parseAmount(row.Tips)
		totalOrders += row.Orders
		out.Items = append(out.Items, row)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return out, err
	}
	for i := range out.Items {
		out.Items[i].SharePercent = sharePercent(parseAmount(out.Items[i].SalesNet), totalSales)
	}
	avg := 0.0
	if totalOrders > 0 {
		avg = math.Round((totalSales/float64(totalOrders))*100) / 100
	}
	out.Summary = domain.WaitersReportSummary{
		TotalSales:    strconv.FormatFloat(math.Round(totalSales*100)/100, 'f', 2, 64),
		TotalOrders:   totalOrders,
		TotalTips:     strconv.FormatFloat(math.Round(totalTips*100)/100, 'f', 2, 64),
		ActiveStaff:   len(out.Items),
		AverageTicket: strconv.FormatFloat(avg, 'f', 2, 64),
	}
	return out, nil
}

func (r *Repository) CashReport(ctx context.Context, s scope, meta domain.ReportMeta, caps domain.ReportCapabilities) (domain.CashReport, error) {
	tx := database.ExecutorFor(ctx, r.pool)
	out := domain.CashReport{
		Summary: domain.CashReportSummary{
			CashExpectedVisible: caps.CashExpectedVisible,
			ExpensesAvailable:   caps.CanReadExpenses(),
			OpeningTotal:        "0",
			CountedTotal:        "0",
			ExpensesTotal:       "0",
		},
		Shifts:             []domain.CashShiftReportRow{},
		ExpensesByCategory: []domain.ExpenseCategoryRow{},
		Expenses:           []domain.ExpenseReportRow{},
	}
	if _, err := tx.Exec(ctx, `SET LOCAL statement_timeout = '8s'`); err != nil {
		return out, err
	}

	shiftRows, err := tx.Query(ctx, `
		SELECT
		  cs.id::text,
		  cr.name,
		  opened.full_name,
		  COALESCE(closed.full_name,''),
		  cs.business_date::text,
		  cs.status,
		  round(cs.opening_amount,2)::text,
		  round(COALESCE(shift_totals.income,0),2)::text,
		  round(COALESCE(shift_totals.expense,0),2)::text,
		  round(COALESCE(cs.closing_expected_amount, cs.opening_amount + COALESCE(shift_totals.income,0) - COALESCE(shift_totals.expense,0)),2)::text,
		  CASE WHEN cs.closing_counted_amount IS NULL THEN NULL ELSE round(cs.closing_counted_amount,2)::text END,
		  CASE WHEN cs.variance_amount IS NULL THEN NULL ELSE round(cs.variance_amount,2)::text END,
		  to_char(cs.opened_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),
		  COALESCE(to_char(cs.closed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),'')
		FROM cash_shifts cs
		JOIN cash_registers cr ON cr.id=cs.cash_register_id AND cr.organization_id=cs.organization_id AND cr.location_id=cs.location_id
		JOIN users opened ON opened.id=cs.opened_by AND opened.organization_id=cs.organization_id
		LEFT JOIN users closed ON closed.id=cs.closed_by AND closed.organization_id=cs.organization_id
		LEFT JOIN LATERAL (
		  SELECT
		    COALESCE(sum(cm.amount) FILTER (WHERE cm.movement_type='income'),0) AS income,
		    COALESCE(sum(cm.amount) FILTER (WHERE cm.movement_type='expense'),0) AS expense
		  FROM cash_movements cm
		  WHERE cm.shift_id=cs.id AND cm.organization_id=cs.organization_id AND cm.location_id=cs.location_id
		    AND cm.source_type NOT IN ('cash_tip','tip_payout')
		) shift_totals ON true
		WHERE cs.organization_id=$1 AND cs.location_id=$2
		  AND cs.business_date BETWEEN $3::date AND $4::date
		ORDER BY cs.business_date DESC, cs.opened_at DESC
		LIMIT 200
	`, s.OrganizationID, s.LocationID, meta.From, meta.To)
	if err != nil {
		return out, err
	}
	var openingSum, expectedSum, countedSum, varianceSum float64
	for shiftRows.Next() {
		var row domain.CashShiftReportRow
		var expectedVal string
		var countedVal, varianceVal *string
		if err := shiftRows.Scan(
			&row.ID, &row.RegisterName, &row.OpenedByName, &row.ClosedByName,
			&row.BusinessDate, &row.Status, &row.OpeningAmount, &row.IncomeAmount, &row.ExpenseAmount,
			&expectedVal, &countedVal, &varianceVal, &row.OpenedAt, &row.ClosedAt,
		); err != nil {
			shiftRows.Close()
			return out, err
		}
		openingSum += parseAmount(row.OpeningAmount)
		if row.Status == "open" {
			out.Summary.OpenShifts++
		} else {
			out.Summary.ClosedShifts++
		}
		if countedVal != nil {
			countedSum += parseAmount(*countedVal)
			row.CountedAmount = countedVal
		}
		if caps.CashExpectedVisible {
			e := expectedVal
			row.ExpectedAmount = &e
			expectedSum += parseAmount(e)
			if varianceVal != nil {
				row.VarianceAmount = varianceVal
				varianceSum += parseAmount(*varianceVal)
			}
		}
		out.Shifts = append(out.Shifts, row)
	}
	shiftRows.Close()
	if err := shiftRows.Err(); err != nil {
		return out, err
	}
	out.Summary.ShiftsCount = len(out.Shifts)
	out.Summary.OpeningTotal = strconv.FormatFloat(math.Round(openingSum*100)/100, 'f', 2, 64)
	out.Summary.CountedTotal = strconv.FormatFloat(math.Round(countedSum*100)/100, 'f', 2, 64)
	if caps.CashExpectedVisible {
		expStr := strconv.FormatFloat(math.Round(expectedSum*100)/100, 'f', 2, 64)
		varStr := strconv.FormatFloat(math.Round(varianceSum*100)/100, 'f', 2, 64)
		out.Summary.ExpectedTotal = &expStr
		out.Summary.VarianceTotal = &varStr
	}

	if caps.CanReadExpenses() {
		catRows, err := tx.Query(ctx, `
			SELECT ec.name, count(*)::int, round(sum(e.amount),2)::text
			FROM expenses e
			JOIN expense_categories ec ON ec.id=e.category_id AND ec.organization_id=e.organization_id
			WHERE e.organization_id=$1 AND e.location_id=$2 AND e.status='active'
			  AND e.business_date BETWEEN $3::date AND $4::date
			GROUP BY ec.name
			ORDER BY sum(e.amount) DESC, ec.name
		`, s.OrganizationID, s.LocationID, meta.From, meta.To)
		if err != nil {
			return out, err
		}
		var expTotal float64
		var expCount int
		for catRows.Next() {
			var row domain.ExpenseCategoryRow
			if err := catRows.Scan(&row.CategoryName, &row.Count, &row.Total); err != nil {
				catRows.Close()
				return out, err
			}
			expTotal += parseAmount(row.Total)
			expCount += row.Count
			out.ExpensesByCategory = append(out.ExpensesByCategory, row)
		}
		catRows.Close()
		if err := catRows.Err(); err != nil {
			return out, err
		}
		for i := range out.ExpensesByCategory {
			out.ExpensesByCategory[i].SharePercent = sharePercent(parseAmount(out.ExpensesByCategory[i].Total), expTotal)
		}
		out.Summary.ExpensesCount = expCount
		out.Summary.ExpensesTotal = strconv.FormatFloat(math.Round(expTotal*100)/100, 'f', 2, 64)

		expRows, err := tx.Query(ctx, `
			SELECT
			  e.id::text,
			  e.business_date::text,
			  ec.name,
			  e.description,
			  COALESCE(pm.name,e.payment_method),
			  COALESCE(u.full_name,''),
			  round(e.amount,2)::text
			FROM expenses e
			JOIN expense_categories ec ON ec.id=e.category_id AND ec.organization_id=e.organization_id
			LEFT JOIN payment_methods pm ON pm.organization_id=e.organization_id AND pm.code=e.payment_method
			LEFT JOIN users u ON u.id=e.created_by AND u.organization_id=e.organization_id
			WHERE e.organization_id=$1 AND e.location_id=$2 AND e.status='active'
			  AND e.business_date BETWEEN $3::date AND $4::date
			ORDER BY e.business_date DESC, e.created_at DESC
			LIMIT 200
		`, s.OrganizationID, s.LocationID, meta.From, meta.To)
		if err != nil {
			return out, err
		}
		for expRows.Next() {
			var row domain.ExpenseReportRow
			if err := expRows.Scan(&row.ID, &row.BusinessDate, &row.CategoryName, &row.Description, &row.PaymentMethodName, &row.CreatedByName, &row.Amount); err != nil {
				expRows.Close()
				return out, err
			}
			out.Expenses = append(out.Expenses, row)
		}
		expRows.Close()
		if err := expRows.Err(); err != nil {
			return out, err
		}
	}
	return out, nil
}

func (r *Repository) CancellationsReport(ctx context.Context, s scope, meta domain.ReportMeta, caps domain.ReportCapabilities, labels map[string]string) (domain.CancellationsReport, error) {
	tx := database.ExecutorFor(ctx, r.pool)
	out := domain.CancellationsReport{
		Summary: domain.CancellationsReportSummary{
			CancelledOrdersTotal: "0",
			RefundsTotal:         "0",
			VoidedExpensesTotal:  "0",
			ExpensesAvailable:    caps.CanReadExpenses(),
		},
		CancelledOrders: []domain.CancelledOrderRow{},
		Refunds:         []domain.PaymentRefundRow{},
		VoidedExpenses:  []domain.VoidedExpenseRow{},
	}
	if _, err := tx.Exec(ctx, `SET LOCAL statement_timeout = '8s'`); err != nil {
		return out, err
	}

	ordRows, err := tx.Query(ctx, `
		WITH `+reportWindowBoundsSQL+`
		SELECT
		  o.id::text,
		  COALESCE(o.code,''),
		  CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END,
		  COALESCE(o.customer_name,''),
		  COALESCE(t.name,''),
		  COALESCE(u.full_name,''),
		  round(o.total,2)::text,
		  to_char(o.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),
		  to_char(o.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"')
		FROM orders o
		CROSS JOIN bounds b
		LEFT JOIN tables t ON t.id=o.table_id AND t.organization_id=o.organization_id
		LEFT JOIN users u ON u.id=COALESCE(o.waiter_id,o.created_by) AND u.organization_id=o.organization_id
		WHERE o.organization_id=$1 AND o.location_id=$2 AND o.status='cancelado'
		  AND o.updated_at >= b.start_at AND o.updated_at < b.end_at
		  AND ($5='' OR CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END = $5)
		ORDER BY o.updated_at DESC
		LIMIT 200
	`, s.OrganizationID, s.LocationID, meta.From, meta.To, meta.Channel)
	if err != nil {
		return out, err
	}
	var cancelledSum float64
	for ordRows.Next() {
		var row domain.CancelledOrderRow
		if err := ordRows.Scan(&row.ID, &row.OrderCode, &row.Channel, &row.CustomerName, &row.TableName, &row.WaiterName, &row.Total, &row.CreatedAt, &row.UpdatedAt); err != nil {
			ordRows.Close()
			return out, err
		}
		if lbl := labels[row.Channel]; lbl != "" {
			row.ChannelLabel = lbl
		} else {
			row.ChannelLabel = row.Channel
		}
		cancelledSum += parseAmount(row.Total)
		out.CancelledOrders = append(out.CancelledOrders, row)
	}
	ordRows.Close()
	if err := ordRows.Err(); err != nil {
		return out, err
	}
	out.Summary.CancelledOrdersCount = len(out.CancelledOrders)
	out.Summary.CancelledOrdersTotal = strconv.FormatFloat(math.Round(cancelledSum*100)/100, 'f', 2, 64)

	refRows, err := tx.Query(ctx, `
		WITH `+reportWindowBoundsSQL+`
		SELECT
		  pr.id::text,
		  COALESCE(o.code,''),
		  COALESCE(pm.name,p.method),
		  round(pr.amount,2)::text,
		  pr.reason,
		  pr.note,
		  COALESCE(u.full_name,''),
		  to_char(pr.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"')
		FROM payment_refunds pr
		JOIN payments p ON p.id=pr.payment_id AND p.organization_id=pr.organization_id AND p.location_id=pr.location_id
		LEFT JOIN orders o ON o.id=p.order_id AND o.organization_id=p.organization_id
		LEFT JOIN payment_methods pm ON pm.organization_id=p.organization_id AND pm.code=p.method
		LEFT JOIN users u ON u.id=pr.created_by AND u.organization_id=pr.organization_id
		CROSS JOIN bounds b
		WHERE pr.organization_id=$1 AND pr.location_id=$2
		  AND pr.created_at >= b.start_at AND pr.created_at < b.end_at
		  AND ($5='' OR CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END = $5)
		ORDER BY pr.created_at DESC
		LIMIT 200
	`, s.OrganizationID, s.LocationID, meta.From, meta.To, meta.Channel)
	if err != nil {
		return out, err
	}
	var refundsSum float64
	for refRows.Next() {
		var row domain.PaymentRefundRow
		if err := refRows.Scan(&row.ID, &row.OrderCode, &row.MethodName, &row.Amount, &row.Reason, &row.Note, &row.CreatedByName, &row.CreatedAt); err != nil {
			refRows.Close()
			return out, err
		}
		refundsSum += parseAmount(row.Amount)
		out.Refunds = append(out.Refunds, row)
	}
	refRows.Close()
	if err := refRows.Err(); err != nil {
		return out, err
	}
	out.Summary.RefundsCount = len(out.Refunds)
	out.Summary.RefundsTotal = strconv.FormatFloat(math.Round(refundsSum*100)/100, 'f', 2, 64)

	if caps.CanReadExpenses() {
		voidRows, err := tx.Query(ctx, `
			WITH `+reportWindowBoundsSQL+`
			SELECT
			  e.id::text,
			  e.business_date::text,
			  ec.name,
			  e.description,
			  round(e.amount,2)::text,
			  e.void_reason,
			  COALESCE(u.full_name,''),
			  COALESCE(to_char(e.voided_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),'')
			FROM expenses e
			JOIN expense_categories ec ON ec.id=e.category_id AND ec.organization_id=e.organization_id
			LEFT JOIN users u ON u.id=e.voided_by AND u.organization_id=e.organization_id
			CROSS JOIN bounds b
			WHERE e.organization_id=$1 AND e.location_id=$2 AND e.status='void'
			  AND COALESCE(e.voided_at,e.updated_at) >= b.start_at AND COALESCE(e.voided_at,e.updated_at) < b.end_at
			ORDER BY e.voided_at DESC NULLS LAST
			LIMIT 200
		`, s.OrganizationID, s.LocationID, meta.From, meta.To)
		if err != nil {
			return out, err
		}
		var voidSum float64
		for voidRows.Next() {
			var row domain.VoidedExpenseRow
			if err := voidRows.Scan(&row.ID, &row.BusinessDate, &row.CategoryName, &row.Description, &row.Amount, &row.VoidReason, &row.VoidedByName, &row.VoidedAt); err != nil {
				voidRows.Close()
				return out, err
			}
			voidSum += parseAmount(row.Amount)
			out.VoidedExpenses = append(out.VoidedExpenses, row)
		}
		voidRows.Close()
		if err := voidRows.Err(); err != nil {
			return out, err
		}
		out.Summary.VoidedExpensesCount = len(out.VoidedExpenses)
		out.Summary.VoidedExpensesTotal = strconv.FormatFloat(math.Round(voidSum*100)/100, 'f', 2, 64)
	}
	return out, nil
}

func (r *Repository) InventoryReport(ctx context.Context, s scope, meta domain.ReportMeta, caps domain.ReportCapabilities) (domain.InventoryReport, error) {
	tx := database.ExecutorFor(ctx, r.pool)
	out := domain.InventoryReport{
		Summary: domain.InventoryReportSummary{
			InventoryAvailable: caps.CanReadInventory(),
			PurchasesAvailable: caps.CanReadPurchases(),
			StockValuation:     "0",
			WasteValue:         "0",
			PurchasesTotal:     "0",
		},
		Valuation:           []domain.StockValuationRow{},
		Adjustments:         []domain.StockAdjustmentRow{},
		PurchasesBySupplier: []domain.SupplierPurchaseRow{},
		Purchases:           []domain.PurchaseOrderReportRow{},
	}
	if _, err := tx.Exec(ctx, `SET LOCAL statement_timeout = '8s'`); err != nil {
		return out, err
	}

	if caps.CanReadInventory() {
		valRows, err := tx.Query(ctx, `
			SELECT
			  ii.id::text,
			  COALESCE(p.name,ii.name),
			  COALESCE(u.name,ii.unit),
			  COALESCE(sb.quantity,0)::text,
			  COALESCE(ils.minimum_stock,ii.minimum_stock,0)::text,
			  round(COALESCE(sb.average_unit_cost,0),4)::text,
			  round(COALESCE(sb.quantity,0) * COALESCE(sb.average_unit_cost,0),2)::text,
			  CASE
			    WHEN COALESCE(sb.quantity,0)<=0 THEN 'out'
			    WHEN COALESCE(ils.minimum_stock,ii.minimum_stock)>0 AND COALESCE(sb.quantity,0)<=COALESCE(ils.minimum_stock,ii.minimum_stock) THEN 'low'
			    ELSE 'ok'
			  END
			FROM inventory_items ii
			LEFT JOIN products p ON p.id=ii.product_id AND p.organization_id=ii.organization_id
			LEFT JOIN inventory_units u ON u.organization_id=ii.organization_id AND u.code=ii.unit
			LEFT JOIN inventory_location_settings ils ON ils.organization_id=ii.organization_id AND ils.location_id=$2 AND ils.inventory_item_id=ii.id
			LEFT JOIN stock_balances sb ON sb.organization_id=ii.organization_id AND sb.location_id=$2 AND sb.inventory_item_id=ii.id
			WHERE ii.organization_id=$1 AND ii.active
			  AND COALESCE(ils.active, CASE WHEN sb.inventory_item_id IS NOT NULL THEN true END) IS TRUE
			ORDER BY (COALESCE(sb.quantity,0) * COALESCE(sb.average_unit_cost,0)) DESC, COALESCE(p.name,ii.name)
			LIMIT 250
		`, s.OrganizationID, s.LocationID)
		if err != nil {
			return out, err
		}
		var valuationSum float64
		for valRows.Next() {
			var row domain.StockValuationRow
			if err := valRows.Scan(&row.ItemID, &row.Name, &row.UnitName, &row.Quantity, &row.MinimumStock, &row.AverageUnitCost, &row.TotalValue, &row.Status); err != nil {
				valRows.Close()
				return out, err
			}
			valuationSum += parseAmount(row.TotalValue)
			if row.Status == "low" {
				out.Summary.LowStockCount++
			} else if row.Status == "out" {
				out.Summary.OutOfStockCount++
			}
			out.Valuation = append(out.Valuation, row)
		}
		valRows.Close()
		if err := valRows.Err(); err != nil {
			return out, err
		}
		out.Summary.StockItemsCount = len(out.Valuation)
		out.Summary.StockValuation = strconv.FormatFloat(math.Round(valuationSum*100)/100, 'f', 2, 64)

		adjRows, err := tx.Query(ctx, `
			WITH `+reportWindowBoundsSQL+`
			SELECT
			  sm.id::text,
			  COALESCE(p.name,ii.name),
			  COALESCE(u.name,ii.unit),
			  COALESCE(ia.movement_type,sm.movement_type),
			  COALESCE(iar.label,ia.reason,sm.movement_type),
			  sm.quantity_delta::text,
			  round(COALESCE(sm.value_delta,0),2)::text,
			  COALESCE(ia.observation,sm.note,''),
			  COALESCE(usr.full_name,''),
			  to_char(sm.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"')
			FROM stock_movements sm
			CROSS JOIN bounds b
			JOIN inventory_items ii ON ii.id=sm.inventory_item_id AND ii.organization_id=sm.organization_id
			LEFT JOIN products p ON p.id=sm.product_id AND p.organization_id=sm.organization_id
			LEFT JOIN inventory_units u ON u.organization_id=ii.organization_id AND u.code=ii.unit
			LEFT JOIN inventory_adjustments ia ON ia.id=sm.source_id AND ia.organization_id=sm.organization_id AND sm.source_type='inventory_adjustment'
			LEFT JOIN inventory_adjustment_reasons iar ON iar.code=ia.reason AND iar.movement_type=ia.movement_type
			LEFT JOIN users usr ON usr.id=sm.created_by
			WHERE sm.organization_id=$1 AND sm.location_id=$2
			  AND sm.source_type='inventory_adjustment'
			  AND sm.created_at >= b.start_at AND sm.created_at < b.end_at
			ORDER BY sm.created_at DESC
			LIMIT 200
		`, s.OrganizationID, s.LocationID, meta.From, meta.To)
		if err != nil {
			return out, err
		}
		var wasteSum float64
		var wasteCount int
		for adjRows.Next() {
			var row domain.StockAdjustmentRow
			if err := adjRows.Scan(&row.ID, &row.ItemName, &row.UnitName, &row.MovementType, &row.ReasonLabel, &row.QuantityDelta, &row.ValueDelta, &row.Observation, &row.CreatedByName, &row.CreatedAt); err != nil {
				adjRows.Close()
				return out, err
			}
			if row.MovementType == "exit" || parseAmount(row.QuantityDelta) < 0 {
				wasteCount++
				wasteSum += math.Abs(parseAmount(row.ValueDelta))
			}
			out.Adjustments = append(out.Adjustments, row)
		}
		adjRows.Close()
		if err := adjRows.Err(); err != nil {
			return out, err
		}
		out.Summary.WasteCount = wasteCount
		out.Summary.WasteValue = strconv.FormatFloat(math.Round(wasteSum*100)/100, 'f', 2, 64)
	}

	if caps.CanReadPurchases() {
		supRows, err := tx.Query(ctx, `
			WITH `+reportWindowBoundsSQL+`
			SELECT
			  sp.name,
			  count(*)::int,
			  count(*) FILTER (WHERE po.status IN ('received','partially_received'))::int,
			  round(COALESCE(sum(po.total),0),2)::text
			FROM purchase_orders po
			JOIN suppliers sp ON sp.id=po.supplier_id AND sp.organization_id=po.organization_id
			CROSS JOIN bounds b
			WHERE po.organization_id=$1 AND po.location_id=$2 AND po.status<>'cancelled'
			  AND po.created_at >= b.start_at AND po.created_at < b.end_at
			GROUP BY sp.name
			ORDER BY sum(po.total) DESC, sp.name
		`, s.OrganizationID, s.LocationID, meta.From, meta.To)
		if err != nil {
			return out, err
		}
		var purTotal float64
		var purCount int
		for supRows.Next() {
			var row domain.SupplierPurchaseRow
			if err := supRows.Scan(&row.SupplierName, &row.OrdersCount, &row.ReceivedCount, &row.TotalAmount); err != nil {
				supRows.Close()
				return out, err
			}
			purTotal += parseAmount(row.TotalAmount)
			purCount += row.OrdersCount
			out.PurchasesBySupplier = append(out.PurchasesBySupplier, row)
		}
		supRows.Close()
		if err := supRows.Err(); err != nil {
			return out, err
		}
		for i := range out.PurchasesBySupplier {
			out.PurchasesBySupplier[i].SharePercent = sharePercent(parseAmount(out.PurchasesBySupplier[i].TotalAmount), purTotal)
		}
		out.Summary.PurchasesCount = purCount
		out.Summary.PurchasesTotal = strconv.FormatFloat(math.Round(purTotal*100)/100, 'f', 2, 64)

		poRows, err := tx.Query(ctx, `
			WITH `+reportWindowBoundsSQL+`
			SELECT
			  po.id::text,
			  sp.name,
			  po.status,
			  (SELECT count(*)::int FROM purchase_order_items poi WHERE poi.organization_id=po.organization_id AND poi.purchase_order_id=po.id),
			  round(po.total,2)::text,
			  to_char(po.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),
			  COALESCE(po.expected_at::text,'')
			FROM purchase_orders po
			JOIN suppliers sp ON sp.id=po.supplier_id AND sp.organization_id=po.organization_id
			CROSS JOIN bounds b
			WHERE po.organization_id=$1 AND po.location_id=$2 AND po.status<>'cancelled'
			  AND po.created_at >= b.start_at AND po.created_at < b.end_at
			ORDER BY po.created_at DESC
			LIMIT 200
		`, s.OrganizationID, s.LocationID, meta.From, meta.To)
		if err != nil {
			return out, err
		}
		for poRows.Next() {
			var row domain.PurchaseOrderReportRow
			if err := poRows.Scan(&row.ID, &row.SupplierName, &row.Status, &row.ItemCount, &row.Total, &row.CreatedAt, &row.ExpectedAt); err != nil {
				poRows.Close()
				return out, err
			}
			out.Purchases = append(out.Purchases, row)
		}
		poRows.Close()
		if err := poRows.Err(); err != nil {
			return out, err
		}
	}
	return out, nil
}

func fiscalTypeLabel(docType string) string {
	switch docType {
	case "invoice":
		return "Factura"
	case "receipt":
		return "Boleta"
	case "credit_note":
		return "Nota de crédito"
	default:
		return docType
	}
}

func (r *Repository) CustomersFiscalReport(ctx context.Context, s scope, meta domain.ReportMeta, caps domain.ReportCapabilities) (domain.CustomersFiscalReport, error) {
	tx := database.ExecutorFor(ctx, r.pool)
	out := domain.CustomersFiscalReport{
		Summary: domain.CustomersFiscalSummary{
			CustomersAvailable:   caps.CanReadCustomers(),
			FiscalAvailable:      caps.CanReadFiscal(),
			IdentifiedSalesTotal: "0",
			FiscalNetTotal:       "0",
			FiscalTaxTotal:       "0",
			FiscalGrandTotal:     "0",
		},
		TopCustomers:    []domain.TopCustomerRow{},
		FiscalByType:    []domain.FiscalTypeRow{},
		FiscalDocuments: []domain.FiscalDocumentReportRow{},
	}
	if _, err := tx.Exec(ctx, `SET LOCAL statement_timeout = '8s'`); err != nil {
		return out, err
	}

	if caps.CanReadCustomers() {
		custRows, err := tx.Query(ctx, `
			WITH `+reportWindowBoundsSQL+`,
			`+reportPaidOrdersSQL+`
			SELECT
			  c.id::text,
			  c.display_name,
			  CASE WHEN COALESCE(c.document_number,'')<>'' THEN trim(COALESCE(c.document_type,'')||' '||c.document_number) ELSE '' END,
			  CASE WHEN c.vip_override THEN 'vip' WHEN c.visit_count>=5 THEN 'frequent' WHEN c.visit_count>=2 THEN 'recurrent' ELSE 'new' END,
			  count(*)::int,
			  round(sum(po.total),2)::text,
			  round(sum(po.total)/count(*),2)::text,
			  c.visit_count,
			  to_char(max(po.last_paid_at) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"')
			FROM paid_orders po
			JOIN customers c ON c.id=po.customer_id AND c.organization_id=$1
			WHERE po.customer_id IS NOT NULL
			GROUP BY c.id, c.display_name, c.document_type, c.document_number, c.vip_override, c.visit_count
			ORDER BY sum(po.total) DESC, count(*) DESC, c.display_name
			LIMIT 200
		`, s.OrganizationID, s.LocationID, meta.From, meta.To, "")
		if err != nil {
			return out, err
		}
		var identifiedSum float64
		for custRows.Next() {
			var row domain.TopCustomerRow
			if err := custRows.Scan(&row.CustomerID, &row.DisplayName, &row.DocumentLabel, &row.Segment, &row.OrdersInRange, &row.SpentInRange, &row.AverageTicket, &row.TotalVisits, &row.LastOrderAt); err != nil {
				custRows.Close()
				return out, err
			}
			identifiedSum += parseAmount(row.SpentInRange)
			if row.OrdersInRange >= 2 || row.TotalVisits >= 2 {
				out.Summary.RepeatCustomersInPeriod++
			}
			out.TopCustomers = append(out.TopCustomers, row)
		}
		custRows.Close()
		if err := custRows.Err(); err != nil {
			return out, err
		}
		out.Summary.ActiveCustomersInPeriod = len(out.TopCustomers)
		out.Summary.IdentifiedSalesTotal = strconv.FormatFloat(math.Round(identifiedSum*100)/100, 'f', 2, 64)
	}

	if caps.CanReadFiscal() {
		typeRows, err := tx.Query(ctx, `
			SELECT
			  d.document_type,
			  count(*)::int,
			  count(*) FILTER (WHERE d.status='ACCEPTED')::int,
			  count(*) FILTER (WHERE d.status IN ('PENDING','SENDING','ERROR','REJECTED','OBSERVED'))::int,
			  round(COALESCE(sum(d.net_total) FILTER (WHERE d.status<>'CANCELLED'),0),2)::text,
			  round(COALESCE(sum(d.tax_total) FILTER (WHERE d.status<>'CANCELLED'),0),2)::text,
			  round(COALESCE(sum(d.total) FILTER (WHERE d.status<>'CANCELLED'),0),2)::text
			FROM fiscal_documents d
			WHERE d.organization_id=$1 AND d.location_id=$2
			  AND d.issue_date BETWEEN $3::date AND $4::date
			GROUP BY d.document_type
			ORDER BY d.document_type
		`, s.OrganizationID, s.LocationID, meta.From, meta.To)
		if err != nil {
			return out, err
		}
		var netSum, taxSum, grandSum float64
		for typeRows.Next() {
			var row domain.FiscalTypeRow
			if err := typeRows.Scan(&row.DocumentType, &row.Count, &row.AcceptedCount, &row.PendingOrErrorCount, &row.NetTotal, &row.TaxTotal, &row.Total); err != nil {
				typeRows.Close()
				return out, err
			}
			row.Label = fiscalTypeLabel(row.DocumentType)
			out.Summary.FiscalCount += row.Count
			if row.DocumentType == "invoice" {
				out.Summary.InvoicesCount += row.Count
			} else if row.DocumentType == "receipt" {
				out.Summary.ReceiptsCount += row.Count
			}
			netSum += parseAmount(row.NetTotal)
			taxSum += parseAmount(row.TaxTotal)
			grandSum += parseAmount(row.Total)
			out.FiscalByType = append(out.FiscalByType, row)
		}
		typeRows.Close()
		if err := typeRows.Err(); err != nil {
			return out, err
		}
		out.Summary.FiscalNetTotal = strconv.FormatFloat(math.Round(netSum*100)/100, 'f', 2, 64)
		out.Summary.FiscalTaxTotal = strconv.FormatFloat(math.Round(taxSum*100)/100, 'f', 2, 64)
		out.Summary.FiscalGrandTotal = strconv.FormatFloat(math.Round(grandSum*100)/100, 'f', 2, 64)

		docRows, err := tx.Query(ctx, `
			SELECT
			  d.id::text,
			  d.document_type,
			  d.series || '-' || lpad(d.number::text, 8, '0'),
			  d.issue_date::text,
			  COALESCE(o.code,''),
			  COALESCE(NULLIF(d.customer_name,''),'Cliente general'),
			  CASE WHEN COALESCE(d.customer_document_number,'')<>'' THEN trim(COALESCE(d.customer_document_type,'')||' '||d.customer_document_number) ELSE '' END,
			  round(d.net_total,2)::text,
			  round(d.tax_total,2)::text,
			  round(d.total,2)::text,
			  d.status
			FROM fiscal_documents d
			LEFT JOIN orders o ON o.id=d.order_id AND o.organization_id=d.organization_id
			WHERE d.organization_id=$1 AND d.location_id=$2
			  AND d.issue_date BETWEEN $3::date AND $4::date
			ORDER BY d.issue_date DESC, d.created_at DESC
			LIMIT 200
		`, s.OrganizationID, s.LocationID, meta.From, meta.To)
		if err != nil {
			return out, err
		}
		for docRows.Next() {
			var row domain.FiscalDocumentReportRow
			if err := docRows.Scan(&row.ID, &row.DocumentType, &row.FullNumber, &row.IssueDate, &row.OrderCode, &row.CustomerName, &row.CustomerDocument, &row.NetTotal, &row.TaxTotal, &row.Total, &row.Status); err != nil {
				docRows.Close()
				return out, err
			}
			row.DocumentLabel = fiscalTypeLabel(row.DocumentType)
			out.FiscalDocuments = append(out.FiscalDocuments, row)
		}
		docRows.Close()
		if err := docRows.Err(); err != nil {
			return out, err
		}
	}
	return out, nil
}
