package postgres

import (
	"context"
	"os"
	"testing"

	"github.com/foods-platform/foods-backend/internal/modules/reporting/domain"
	"github.com/foods-platform/foods-backend/internal/platform/database"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type reportQueryCount struct{ statements int }

func TestReportsGroupQRWithSalonAndCounterWithPickup(t *testing.T) {
	f := newReportsFixture(t)
	for _, row := range []struct{ channel, amount, name string }{{"salon", "20", "Mesa"}, {"whatsapp", "30", "Mesa QR"}, {"mostrador", "40", "Mostrador"}, {"recojo", "50", "Recojo"}, {"delivery", "60", "Delivery"}} {
		id := f.order(t, row.channel, row.amount, row.amount)
		f.payment(t, id, row.amount, "cash", "2026-11-01T08:00:00Z")
		f.exec(t, `INSERT INTO order_items(organization_id,order_id,name,qty,unit_price) VALUES($1,$2,$3,1,$4::numeric)`, f.s.OrganizationID, id, row.name, row.amount)
	}
	meta := reportTestMeta()
	all, err := f.repo.SalesReport(f.ctx, f.s, meta, map[string]string{"salon": "Salón", "recojo": "Recojo en local", "delivery": "Delivery"})
	if err != nil {
		t.Fatal(err)
	}
	if len(all.ByChannel) != 3 || all.Summary.SalesNet != "200.00" {
		t.Fatalf("unexpected groups or totals: %+v", all)
	}
	for _, row := range all.ByChannel {
		if row.Value == "whatsapp" || row.Value == "mostrador" {
			t.Fatalf("origin exposed as service type: %+v", row)
		}
	}
	meta.Channel = "salon"
	salon, err := f.repo.SalesReport(f.ctx, f.s, meta, nil)
	if err != nil || salon.Summary.SalesNet != "50.00" || salon.Summary.PaidOrders != 2 {
		t.Fatalf("QR missing from Salón: %+v %v", salon, err)
	}
	products, err := f.repo.ProductsReport(f.ctx, f.s, meta)
	if err != nil || products.Summary.TotalRevenue != "50.00" || len(products.Products) != 2 {
		t.Fatalf("product filter lost QR: %+v %v", products, err)
	}
	meta.Channel = "recojo"
	pickup, err := f.repo.SalesReport(f.ctx, f.s, meta, nil)
	if err != nil || pickup.Summary.SalesNet != "90.00" || pickup.Summary.PaidOrders != 2 {
		t.Fatalf("counter missing from pickup: %+v %v", pickup, err)
	}
}

func (c *reportQueryCount) TraceQueryStart(ctx context.Context, _ *pgx.Conn, _ pgx.TraceQueryStartData) context.Context {
	c.statements++
	return ctx
}
func (*reportQueryCount) TraceQueryEnd(context.Context, *pgx.Conn, pgx.TraceQueryEndData) {}

type reportsFixture struct {
	ctx                              context.Context
	tx                               pgx.Tx
	repo                             *Repository
	s                                scope
	otherLocation, otherOrganization string
	queries                          *reportQueryCount
}

// Session-local tables isolate these SQL regressions even when the full suite
// runs against the same disposable PostgreSQL instance.
func newReportsFixture(t testing.TB) *reportsFixture {
	t.Helper()
	if os.Getenv("DATABASE_URL") == "" {
		t.Skip("DATABASE_URL no configurado")
	}
	config, err := pgxpool.ParseConfig(os.Getenv("DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	queries := &reportQueryCount{}
	config.ConnConfig.Tracer = queries
	pool, err := pgxpool.NewWithConfig(context.Background(), config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	tx, err := pool.Begin(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = tx.Rollback(context.Background()) })
	f := &reportsFixture{ctx: database.WithTransaction(context.Background(), pool, tx), tx: tx, repo: New(pool), queries: queries}
	f.exec(t, `
	CREATE TEMP TABLE locations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid,timezone text,active boolean DEFAULT true);
	CREATE TEMP TABLE users(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid,platform_admin boolean DEFAULT false,active boolean DEFAULT true);
	CREATE TEMP TABLE roles(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid,permissions text[],system_key text,active boolean DEFAULT true);
	CREATE TEMP TABLE user_roles(user_id uuid,role_id uuid,location_id uuid);
	CREATE TEMP TABLE organization_modules(organization_id uuid,module_key text,active boolean);
	CREATE TEMP TABLE orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid,location_id uuid,code text DEFAULT '',channel text,total numeric(18,4),delivery_fee numeric DEFAULT 0,customer_id uuid,waiter_id uuid,created_by uuid,status text DEFAULT 'entregado',paid_amount numeric,courtesy_closed_at timestamptz);
	CREATE TEMP TABLE payments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid,location_id uuid,order_id uuid,amount numeric(18,4),method text,created_at timestamptz);
	CREATE TEMP TABLE payment_refunds(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid,location_id uuid,payment_id uuid,amount numeric(18,4),created_at timestamptz);
	CREATE TEMP TABLE payment_tips(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid,location_id uuid,order_id uuid,amount numeric(18,4),method text,created_at timestamptz);
	CREATE TEMP TABLE payment_methods(organization_id uuid,code text,name text,affects_cash boolean);
	CREATE TEMP TABLE order_items(organization_id uuid,order_id uuid,product_id uuid,name text,qty numeric(18,4),unit_price numeric(18,4),item_type text DEFAULT 'product',id uuid DEFAULT gen_random_uuid());
	CREATE TEMP TABLE order_benefits(id uuid DEFAULT gen_random_uuid(),organization_id uuid,location_id uuid,order_id uuid,kind text,voided_at timestamptz);
	CREATE TEMP TABLE order_benefit_items(benefit_id uuid,organization_id uuid,order_item_id uuid,amount numeric,cost numeric);
	CREATE TEMP TABLE products(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid,category_id uuid);
	CREATE TEMP TABLE menu_categories(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid,name text);
	CREATE INDEX ON payments(organization_id,location_id,created_at);
	CREATE INDEX ON payments(organization_id,location_id,order_id,created_at DESC);
	CREATE INDEX ON payment_refunds(organization_id,location_id,created_at);
	CREATE INDEX ON payment_tips(organization_id,location_id,created_at);
	`)
	if err := tx.QueryRow(f.ctx, `SELECT gen_random_uuid()::text,gen_random_uuid()::text`).Scan(&f.s.OrganizationID, &f.otherOrganization); err != nil {
		t.Fatal(err)
	}
	f.s.LocationID = f.id(t, `INSERT INTO locations(organization_id,timezone) VALUES($1,'America/Lima') RETURNING id::text`, f.s.OrganizationID)
	f.otherLocation = f.id(t, `INSERT INTO locations(organization_id,timezone) VALUES($1,'America/Lima') RETURNING id::text`, f.s.OrganizationID)
	f.s.UserID = f.id(t, `INSERT INTO users(organization_id) VALUES($1) RETURNING id::text`, f.s.OrganizationID)
	f.exec(t, `INSERT INTO payment_methods VALUES($1,'cash','Efectivo',true),($1,'card','Tarjeta',false)`, f.s.OrganizationID)
	return f
}

func (f *reportsFixture) exec(t testing.TB, sql string, args ...any) {
	t.Helper()
	if _, err := f.tx.Exec(f.ctx, sql, args...); err != nil {
		t.Fatal(err)
	}
}
func (f *reportsFixture) id(t testing.TB, sql string, args ...any) string {
	t.Helper()
	var id string
	if err := f.tx.QueryRow(f.ctx, sql, args...).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}
func (f *reportsFixture) order(t testing.TB, channel, total, paid string) string {
	return f.id(t, `INSERT INTO orders(organization_id,location_id,channel,total,paid_amount) VALUES($1,$2,$3,$4::numeric,$5::numeric) RETURNING id::text`, f.s.OrganizationID, f.s.LocationID, channel, total, paid)
}
func (f *reportsFixture) payment(t testing.TB, order, amount, method, at string) string {
	return f.id(t, `INSERT INTO payments(organization_id,location_id,order_id,amount,method,created_at) VALUES($1,$2,$3,$4::numeric,$5,$6::timestamptz) RETURNING id::text`, f.s.OrganizationID, f.s.LocationID, order, amount, method, at)
}
func reportTestMeta() domain.ReportMeta {
	return domain.ReportMeta{From: "2026-11-01", To: "2026-11-02"}
}

func (f *reportsFixture) seedPeriod(t testing.TB) {
	a := f.order(t, "salon", "100", "100")
	f.payment(t, a, "40", "cash", "2026-10-31T23:00:00Z")
	f.payment(t, a, "60", "cash", "2026-11-01T06:00:00Z")
	b := f.order(t, "mostrador", "30", "30")
	f.payment(t, b, "30", "card", "2026-11-02T08:00:00Z")
	f.exec(t, `UPDATE orders SET delivery_fee=CASE WHEN id=$1::uuid THEN 5 ELSE 2 END WHERE id IN ($1,$2)`, a, b)
	c := f.order(t, "delivery", "200", "200")
	f.payment(t, c, "200", "card", "2026-11-01T05:00:00Z")
	f.payment(t, c, "0.01", "card", "2026-11-03T05:00:00Z")
	d := f.order(t, "salon", "50", "25")
	f.payment(t, d, "25", "cash", "2026-11-01T07:00:00Z")
	e := f.order(t, "salon", "20", "15")
	payment := f.payment(t, e, "20", "cash", "2026-10-30T06:00:00Z")
	f.exec(t, `INSERT INTO payment_refunds(organization_id,location_id,payment_id,amount,created_at) VALUES($1,$2,$3,5,'2026-11-01T10:00:00Z')`, f.s.OrganizationID, f.s.LocationID, payment)
	cancelled := f.order(t, "salon", "10", "10")
	f.payment(t, cancelled, "10", "cash", "2026-11-02T10:00:00Z")
	f.exec(t, `UPDATE orders SET status='cancelado' WHERE id=$1`, cancelled)
	before := f.order(t, "salon", "999", "999")
	f.payment(t, before, "999", "cash", "2026-11-01T04:59:59Z")
	tipOnly := f.order(t, "whatsapp", "80", "0")
	f.exec(t, `INSERT INTO payment_tips(organization_id,location_id,order_id,amount,method,created_at) VALUES($1,$2,$3,12,'cash','2026-11-01T06:00:00Z'),($1,$2,$4,3,'card','2026-11-02T08:00:00Z'),($1,$2,$5,7,'tip_only','2026-11-02T08:00:00Z')`, f.s.OrganizationID, f.s.LocationID, a, b, tipOnly)
	f.exec(t, `INSERT INTO payments(organization_id,location_id,amount,method,created_at) VALUES($1,$2,999,'cash','2026-11-01T06:00:00Z')`, f.s.OrganizationID, f.s.LocationID)
	for _, other := range []scope{{OrganizationID: f.s.OrganizationID, LocationID: f.otherLocation}, {OrganizationID: f.otherOrganization, LocationID: f.otherLocation}} {
		id := f.id(t, `INSERT INTO orders(organization_id,location_id,channel,total,paid_amount) VALUES($1,$2,'salon',9999,9999) RETURNING id::text`, other.OrganizationID, other.LocationID)
		f.exec(t, `INSERT INTO payments(organization_id,location_id,order_id,amount,method,created_at) VALUES($1,$2,$3,9999,'cash','2026-11-01T06:00:00Z')`, other.OrganizationID, other.LocationID, id)
	}
	category := f.id(t, `INSERT INTO menu_categories(organization_id,name) VALUES($1,'Platos') RETURNING id::text`, f.s.OrganizationID)
	product := f.id(t, `INSERT INTO products(organization_id,category_id) VALUES($1,$2) RETURNING id::text`, f.s.OrganizationID, category)
	f.exec(t, `INSERT INTO order_items VALUES($1,$2,$3,'Sopa',0.5,20),($1,$2,$3,'Sopa',4.5,20),($1,$4,$3,'Café',3,10),($1,$5,$3,'No pagado',1,50),($1,$6,$3,'Cancelado',1,10),($1,$7,$3,'Pago posterior',1,200)`, f.s.OrganizationID, a, product, b, d, cancelled, c)
}

func TestSalesReportConsolidatesMovementsWithoutChangingFinancialMeaning(t *testing.T) {
	f := newReportsFixture(t)
	f.seedPeriod(t)
	f.queries.statements = 0
	r, err := f.repo.SalesReport(f.ctx, f.s, reportTestMeta(), map[string]string{"salon": "Salón", "recojo": "Para llevar", "delivery": "Delivery"})
	if err != nil {
		t.Fatal(err)
	}
	if f.queries.statements != 2 {
		t.Fatalf("want timeout + one data query, got %d statements", f.queries.statements)
	}
	want := domain.SalesReportSummary{SalesNet: "320.00", GrossCollected: "325.00", RefundsTotal: "5.00", TipsTotal: "22.00", DeliveryFees: "7.00", PaidOrders: 2, AverageTicket: "65.00"}
	if r.Summary != want {
		t.Fatalf("summary: got %+v want %+v", r.Summary, want)
	}
	if len(r.ByDay) != 2 || r.ByDay[0].Date != "2026-11-02" || r.ByDay[0].SalesNet != "40.00" || r.ByDay[1].SalesNet != "280.00" {
		t.Fatalf("days: %+v", r.ByDay)
	}
	if len(r.ByChannel) != 3 || r.ByChannel[0].Value != "delivery" || r.ByChannel[0].Orders != 0 || r.ByChannel[1].SalesNet != "90.00" || r.ByChannel[2].Value != "recojo" || r.ByChannel[2].Label != "Para llevar" {
		t.Fatalf("channels: %+v", r.ByChannel)
	}
	if len(r.ByPaymentMethod) != 3 || r.ByPaymentMethod[0].Transactions != 2 || r.ByPaymentMethod[1].Transactions != 3 || r.ByPaymentMethod[2].Tips != "7.00" || r.ByPaymentMethod[2].Transactions != 0 {
		t.Fatalf("methods: %+v", r.ByPaymentMethod)
	}
	meta := reportTestMeta()
	meta.Channel = "recojo"
	filtered, err := f.repo.SalesReport(f.ctx, f.s, meta, nil)
	if err != nil {
		t.Fatal(err)
	}
	if filtered.Summary.SalesNet != "30.00" || filtered.Summary.PaidOrders != 1 || len(filtered.ByChannel) != 1 {
		t.Fatalf("counter channel normalization: %+v", filtered)
	}
}

func TestProductsReportLeavesOutRetainedReservationDeposits(t *testing.T) {
	f := newReportsFixture(t)
	order := f.order(t, "mostrador", "130", "130")
	f.payment(t, order, "130", "cash", "2026-11-01T08:00:00Z")
	f.exec(t, `INSERT INTO order_items(organization_id,order_id,name,qty,unit_price,item_type) VALUES($1,$2,'Lomo',1,40,'product'),($1,$2,'Garantía de reserva no utilizada',1,90,'reservation_deposit')`, f.s.OrganizationID, order)
	products, err := f.repo.ProductsReport(f.ctx, f.s, reportTestMeta())
	if err != nil {
		t.Fatal(err)
	}
	if len(products.Products) != 1 || products.Products[0].Name != "Lomo" || products.Summary.TotalRevenue != "40.00" || len(products.Categories) != 1 {
		t.Fatalf("a retained reservation deposit is not a product: %+v", products)
	}
}

func TestReportsReturnEmptyArraysAndZeroSummaries(t *testing.T) {
	f := newReportsFixture(t)
	sales, err := f.repo.SalesReport(f.ctx, f.s, reportTestMeta(), nil)
	if err != nil {
		t.Fatal(err)
	}
	if sales.Summary.PaidOrders != 0 || sales.Summary.SalesNet != "0.00" || sales.ByDay == nil || sales.ByChannel == nil || sales.ByPaymentMethod == nil || len(sales.ByDay) != 0 {
		t.Fatalf("empty sales: %+v", sales)
	}
	products, err := f.repo.ProductsReport(f.ctx, f.s, reportTestMeta())
	if err != nil {
		t.Fatal(err)
	}
	if products.Products == nil || products.Categories == nil || products.Summary.TotalRevenue != "0.00" {
		t.Fatalf("empty products: %+v", products)
	}
}

func TestSalesReportKeepsRefundOnlyAndTipOnlyActivity(t *testing.T) {
	f := newReportsFixture(t)
	order := f.order(t, "salon", "20", "15")
	payment := f.payment(t, order, "20", "cash", "2026-10-30T12:00:00Z")
	f.exec(t, `INSERT INTO payment_refunds(organization_id,location_id,payment_id,amount,created_at) VALUES($1,$2,$3,5,'2026-11-01T06:00:00Z')`, f.s.OrganizationID, f.s.LocationID, payment)
	f.exec(t, `INSERT INTO payment_tips(organization_id,location_id,order_id,amount,method,created_at) VALUES($1,$2,$3,7,'cash','2026-11-02T06:00:00Z')`, f.s.OrganizationID, f.s.LocationID, order)
	r, err := f.repo.SalesReport(f.ctx, f.s, reportTestMeta(), nil)
	if err != nil {
		t.Fatal(err)
	}
	if r.Summary.SalesNet != "-5.00" || r.Summary.TipsTotal != "7.00" || r.Summary.PaidOrders != 0 || len(r.ByDay) != 2 || r.ByDay[0].Tips != "7.00" || r.ByDay[1].Refunds != "5.00" || len(r.ByChannel) != 1 || r.ByChannel[0].SharePercent != 0 || r.ByPaymentMethod[0].Transactions != 0 {
		t.Fatalf("refund/tip-only report: %+v", r)
	}
}

func TestSalesReportRoundsAfterAggregatingAmounts(t *testing.T) {
	f := newReportsFixture(t)
	order := f.order(t, "salon", "0.014", "0.008")
	payment := f.payment(t, order, "0.007", "cash", "2026-11-01T06:00:00Z")
	f.payment(t, order, "0.007", "cash", "2026-11-01T06:01:00Z")
	f.exec(t, `INSERT INTO payment_refunds(organization_id,location_id,payment_id,amount,created_at) VALUES($1,$2,$3,0.006,'2026-11-01T06:02:00Z')`, f.s.OrganizationID, f.s.LocationID, payment)
	r, err := f.repo.SalesReport(f.ctx, f.s, reportTestMeta(), nil)
	if err != nil {
		t.Fatal(err)
	}
	if r.Summary.GrossCollected != "0.01" || r.Summary.RefundsTotal != "0.01" || r.Summary.SalesNet != "0.01" || r.ByDay[0].SalesNet != "0.01" || r.ByPaymentMethod[0].NetAmount != "0.01" {
		t.Fatalf("rounding moved before aggregation: %+v", r)
	}
}

func TestProductsReportDoesNotMultiplySplitPaymentsAndPreservesCategoryTotals(t *testing.T) {
	f := newReportsFixture(t)
	f.seedPeriod(t)
	f.queries.statements = 0
	r, err := f.repo.ProductsReport(f.ctx, f.s, reportTestMeta())
	if err != nil {
		t.Fatal(err)
	}
	if f.queries.statements != 2 {
		t.Fatalf("want timeout + one data query, got %d", f.queries.statements)
	}
	if r.Summary.TotalRevenue != "130.00" || r.Summary.TotalUnits != "8" || len(r.Products) != 2 || r.Products[0].Orders != 1 || r.Products[0].Revenue != "100.00" || r.Categories[0].ProductsCount != 2 {
		t.Fatalf("ranking: %+v", r)
	}
	f.exec(t, `DELETE FROM order_items`)
	f.exec(t, `INSERT INTO order_items SELECT $1,o.id,p.id,'Plato '||n,1,1 FROM orders o CROSS JOIN products p CROSS JOIN generate_series(1,201) n WHERE o.organization_id=$1 AND o.channel='mostrador'`, f.s.OrganizationID)
	r, err = f.repo.ProductsReport(f.ctx, f.s, reportTestMeta())
	if err != nil {
		t.Fatal(err)
	}
	if len(r.Products) != 200 || r.Summary.TotalRevenue != "200.00" || r.Categories[0].ProductsCount != 201 || r.Categories[0].Revenue != "201.00" {
		t.Fatalf("top 200 must not truncate categories: %+v", r.Summary)
	}
}

func TestReportCapabilitiesAreOneQueryAndStillRevalidateScopeAndRevocation(t *testing.T) {
	f := newReportsFixture(t)
	role := f.id(t, `INSERT INTO roles(organization_id,permissions,system_key) VALUES($1,ARRAY['orders.read','cash.expected.read'],'custom') RETURNING id::text`, f.s.OrganizationID)
	f.exec(t, `INSERT INTO user_roles VALUES($1,$2,$3)`, f.s.UserID, role, f.s.LocationID)
	f.exec(t, `INSERT INTO organization_modules VALUES($1,'reportes',true),($1,'inventario',false),($2,'compras',true)`, f.s.OrganizationID, f.otherOrganization)
	f.queries.statements = 0
	caps, err := f.repo.ReportCapabilities(f.ctx, f.s)
	if err != nil {
		t.Fatal(err)
	}
	if f.queries.statements != 1 || !caps.OrdersRead || !caps.CashExpectedVisible || caps.CashRead || !caps.Modules["reportes"] || caps.Modules["inventario"] || caps.Modules["compras"] {
		t.Fatalf("capabilities: %+v, queries=%d", caps, f.queries.statements)
	}
	other := f.s
	other.LocationID = f.otherLocation
	caps, err = f.repo.ReportCapabilities(f.ctx, other)
	if err != nil {
		t.Fatal(err)
	}
	if caps.OrdersRead || caps.CashExpectedVisible {
		t.Fatal("custom role crossed its location")
	}
	f.exec(t, `UPDATE roles SET system_key='administrator' WHERE id=$1`, role)
	caps, err = f.repo.ReportCapabilities(f.ctx, other)
	if err != nil || !caps.OrdersRead {
		t.Fatalf("reserved administrator scope: %+v %v", caps, err)
	}
	f.exec(t, `UPDATE roles SET active=false WHERE id=$1`, role)
	caps, err = f.repo.ReportCapabilities(f.ctx, f.s)
	if err != nil || caps.OrdersRead {
		t.Fatalf("role revocation was not observed: %+v %v", caps, err)
	}
	f.exec(t, `UPDATE users SET platform_admin=true WHERE id=$1`, f.s.UserID)
	caps, err = f.repo.ReportCapabilities(f.ctx, f.s)
	if err != nil || !caps.PlatformAdmin || !caps.InventoryRead || !caps.CashExpectedVisible {
		t.Fatalf("platform administrator: %+v %v", caps, err)
	}
	f.exec(t, `UPDATE users SET active=false WHERE id=$1`, f.s.UserID)
	if _, err = f.repo.ReportCapabilities(f.ctx, f.s); err == nil {
		t.Fatal("inactive user was accepted")
	}
}
