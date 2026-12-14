package postgres

import (
	"github.com/foods-platform/foods-backend/internal/modules/reporting/domain"
	"testing"
)

func profitFixture(t *testing.T) *reportsFixture {
	f := newReportsFixture(t)
	f.exec(t, `ALTER TABLE order_items ADD COLUMN created_at timestamptz DEFAULT '2026-10-01T12:00:00Z';
 CREATE TEMP TABLE order_item_cost_snapshots(order_item_id uuid,organization_id uuid,location_id uuid,category_name text,total_cost numeric);
 CREATE TEMP TABLE kitchen_batches(organization_id uuid,location_id uuid,status text,closed_at timestamptz,waste_portions int,staff_portions int,unit_cost numeric);`)
	return f
}

func TestProfitabilityCourtesyExpenseUsesHistoricalCostOnlyOnce(t *testing.T) {
	f := profitFixture(t)
	order := f.order(t, "mostrador", "0", "0")
	cost := "18"
	f.profitLine(t, order, "Ceviche", "30", &cost)
	f.exec(t, `UPDATE orders SET courtesy_closed_at='2026-11-01T08:00:00Z' WHERE id=$1`, order)
	benefit := f.id(t, `INSERT INTO order_benefits(organization_id,location_id,order_id,kind) VALUES($1,$2,$3,'courtesy') RETURNING id::text`, f.s.OrganizationID, f.s.LocationID, order)
	f.exec(t, `INSERT INTO order_benefit_items SELECT $1,$2,id,30,18 FROM order_items WHERE order_id=$3`, benefit, f.s.OrganizationID, order)
	meta := reportTestMeta()
	meta.CurrencyDecimals = 2
	report, err := f.repo.ProfitabilityReport(f.ctx, f.s, meta)
	if err != nil {
		t.Fatal(err)
	}
	if report.Summary.SalesNet != "0.00" || report.Summary.RecordedCost != "18.00" || report.Summary.CourtesyCost != "18.00" || report.Summary.GrossMargin == nil || *report.Summary.GrossMargin != "-18.00" {
		t.Fatalf("courtesy cost counted incorrectly: %+v", report.Summary)
	}
}

func (f *reportsFixture) profitLine(t *testing.T, order, name, price string, cost *string) {
	item := f.id(t, `INSERT INTO order_items(organization_id,order_id,name,qty,unit_price) VALUES($1,$2,$3,1,$4::numeric) RETURNING id::text`, f.s.OrganizationID, order, name, price)
	if cost != nil {
		f.exec(t, `INSERT INTO order_item_cost_snapshots VALUES($1,$2,$3,'Platos',$4::numeric)`, item, f.s.OrganizationID, f.s.LocationID, *cost)
	}
}

func TestProfitabilityPreservesHistoricalCostsAndRecognizesSplitPaymentsAndRefunds(t *testing.T) {
	f := profitFixture(t)
	cost := "20"
	a := f.order(t, "salon", "100", "90") // paid_amount already reduced by refund
	f.exec(t, `UPDATE orders SET delivery_fee=10 WHERE id=$1`, a)
	f.profitLine(t, a, "Lomo saltado", "90", &cost)
	f.payment(t, a, "40", "cash", "2026-10-31T20:00:00Z")
	paid := f.payment(t, a, "60", "card", "2026-11-01T06:00:00Z")
	f.exec(t, `INSERT INTO payment_refunds(organization_id,location_id,payment_id,amount,created_at) VALUES($1,$2,$3,10,'2026-11-02T09:00:00Z')`, f.s.OrganizationID, f.s.LocationID, paid)
	b := f.order(t, "recojo", "50", "50")
	f.profitLine(t, b, "Sin costo histórico", "50", nil)
	f.payment(t, b, "50", "cash", "2026-11-02T08:00:00Z")
	old := f.order(t, "salon", "30", "20")
	oldCost := "10"
	f.profitLine(t, old, "Venta anterior", "30", &oldCost)
	oldPaid := f.payment(t, old, "30", "cash", "2026-10-30T08:00:00Z")
	f.exec(t, `INSERT INTO payment_refunds(organization_id,location_id,payment_id,amount,created_at) VALUES($1,$2,$3,10,'2026-11-01T10:00:00Z')`, f.s.OrganizationID, f.s.LocationID, oldPaid)
	partial := f.order(t, "salon", "100", "40")
	f.profitLine(t, partial, "Parcial", "100", &cost)
	f.payment(t, partial, "40", "cash", "2026-11-01T08:00:00Z")
	f.exec(t, `INSERT INTO kitchen_batches VALUES($1,$2,'closed','2026-11-02T10:00:00Z',2,1,3),($1,$3,'closed','2026-11-02T10:00:00Z',999,999,99)`, f.s.OrganizationID, f.s.LocationID, f.otherLocation)

	cancelled := f.order(t, "salon", "999", "999")
	f.profitLine(t, cancelled, "Cancelado", "999", &cost)
	f.payment(t, cancelled, "999", "cash", "2026-11-01T08:00:00Z")
	f.exec(t, `UPDATE orders SET status='cancelado' WHERE id=$1`, cancelled)
	for _, otherScope := range []scope{{OrganizationID: f.s.OrganizationID, LocationID: f.otherLocation}, {OrganizationID: f.otherOrganization, LocationID: f.otherLocation}} {
		other := *f
		other.s = otherScope
		id := other.order(t, "salon", "9999", "9999")
		other.profitLine(t, id, "Otro restaurante o local", "9999", &cost)
		other.payment(t, id, "9999", "cash", "2026-11-01T08:00:00Z")
	}
	f.queries.statements = 0
	meta := reportTestMeta()
	meta.CurrencyDecimals = 2
	r, err := f.repo.ProfitabilityReport(f.ctx, f.s, meta)
	if err != nil {
		t.Fatal(err)
	}
	if f.queries.statements != 2 {
		t.Fatalf("expected timeout + one query, got %d", f.queries.statements)
	}
	if r.Summary.SalesNet != "121.00" || r.Summary.RecordedCost != "20.00" || r.Summary.Refunds != "19.00" || r.Summary.UncostedSales != "50.00" || r.Summary.GrossMargin == nil || *r.Summary.GrossMargin != "51.00" || r.Summary.WasteCost != "6.00" || r.Summary.StaffCost != "3.00" {
		t.Fatalf("summary: %+v", r.Summary)
	}
	if len(r.Products) != 3 || len(r.Categories) != 2 {
		t.Fatalf("rows: %+v", r)
	}
	// No late payment or later refund can move the first recognition date.
	f.payment(t, a, "10", "cash", "2026-11-03T12:00:00Z")
	again, err := f.repo.ProfitabilityReport(f.ctx, f.s, meta)
	if err != nil || again.Summary != r.Summary { // nullable fields require value comparison below
		if err != nil || again.Summary.SalesNet != r.Summary.SalesNet || *again.Summary.GrossMargin != *r.Summary.GrossMargin {
			t.Fatalf("later payment moved recognition: %+v %v", again, err)
		}
	}
	other, err := f.repo.ProfitabilityReport(f.ctx, scope{OrganizationID: f.s.OrganizationID, LocationID: f.otherLocation}, meta)
	if err != nil || len(other.Products) != 1 || other.Summary.SalesNet != "9999.00" {
		t.Fatalf("location isolation: %+v %v", other, err)
	}
}

func TestProfitabilityEmptyAndUnknownCostsStayNull(t *testing.T) {
	f := profitFixture(t)
	meta := domain.ReportMeta{From: "2026-11-01", To: "2026-11-02", CurrencyDecimals: 2}
	r, err := f.repo.ProfitabilityReport(f.ctx, f.s, meta)
	if err != nil || r.Summary.GrossMargin != nil || r.Summary.MarginPercent != nil || len(r.Products) != 0 || r.Products == nil || r.Categories == nil {
		t.Fatalf("empty: %+v %v", r, err)
	}
	id := f.order(t, "salon", "25", "25")
	f.profitLine(t, id, "Plato sin receta", "25", nil)
	f.payment(t, id, "25", "cash", "2026-11-01T05:00:00Z")
	r, err = f.repo.ProfitabilityReport(f.ctx, f.s, meta)
	if err != nil || r.Summary.GrossMargin != nil || r.Products[0].GrossMargin != nil || r.Summary.UncostedSales != "25.00" {
		t.Fatalf("unknown cost treated as zero: %+v %v", r, err)
	}
}

func TestProfitabilitySettlementUsesNetPaymentsAndExcludesEarlierRefunds(t *testing.T) {
	f := profitFixture(t)
	meta := reportTestMeta()
	meta.CurrencyDecimals = 2
	cost := "25"
	id := f.order(t, "salon", "100", "40")
	f.profitLine(t, id, "Primera venta", "100", &cost)
	first := f.payment(t, id, "60", "cash", "2026-11-01T08:00:00Z")
	f.exec(t, `INSERT INTO payment_refunds(organization_id,location_id,payment_id,amount,created_at) VALUES($1,$2,$3,60,'2026-11-01T09:00:00Z')`, f.s.OrganizationID, f.s.LocationID, first)
	f.payment(t, id, "40", "cash", "2026-11-01T10:00:00Z")
	r, err := f.repo.ProfitabilityReport(f.ctx, f.s, meta)
	if err != nil || len(r.Products) != 0 {
		t.Fatalf("partial net balance recognized: %+v %v", r, err)
	}
	f.payment(t, id, "60", "cash", "2026-11-01T11:00:00Z")
	r, err = f.repo.ProfitabilityReport(f.ctx, f.s, meta)
	if err != nil || r.Summary.SalesNet != "100.00" || r.Summary.Refunds != "0.00" || r.Summary.GrossMargin == nil || *r.Summary.GrossMargin != "75.00" {
		t.Fatalf("pre-settlement refund deducted: %+v %v", r, err)
	}

	// A fully refunded editable order cannot use its earlier payment to settle
	// replacement lines. Those products belong to the later net settlement.
	edited := f.order(t, "salon", "80", "0")
	f.profitLine(t, edited, "Línea reemplazada", "80", &cost)
	old := f.payment(t, edited, "100", "cash", "2026-10-30T08:00:00Z")
	f.exec(t, `INSERT INTO payment_refunds(organization_id,location_id,payment_id,amount,created_at) VALUES($1,$2,$3,100,'2026-10-30T09:00:00Z')`, f.s.OrganizationID, f.s.LocationID, old)
	f.exec(t, `UPDATE order_items SET created_at='2026-11-01T07:00:00Z' WHERE order_id=$1`, edited)
	r, err = f.repo.ProfitabilityReport(f.ctx, f.s, meta)
	if err != nil || r.Summary.SalesNet != "100.00" {
		t.Fatalf("replacement lines reused old payment: %+v %v", r, err)
	}
	f.payment(t, edited, "80", "cash", "2026-11-02T08:00:00Z")
	r, err = f.repo.ProfitabilityReport(f.ctx, f.s, meta)
	if err != nil || r.Summary.SalesNet != "180.00" {
		t.Fatalf("replacement settlement: %+v %v", r, err)
	}
}

func TestProfitabilityRecognizesAppliedDepositWithEarlierPaymentTimestamp(t *testing.T) {
	f := profitFixture(t)
	meta := reportTestMeta()
	meta.CurrencyDecimals = 2
	cost := "12"
	id := f.order(t, "salon", "50", "50")
	f.profitLine(t, id, "Pedido con garantía aplicada", "50", &cost)
	f.payment(t, id, "50", "cash", "2026-10-30T08:00:00Z")
	f.exec(t, `UPDATE order_items SET created_at='2026-11-01T08:00:00Z' WHERE order_id=$1`, id)
	r, err := f.repo.ProfitabilityReport(f.ctx, f.s, meta)
	if err != nil || r.Summary.SalesNet != "50.00" || r.Summary.GrossMargin == nil || *r.Summary.GrossMargin != "38.00" {
		t.Fatalf("deposit omitted: %+v %v", r, err)
	}
}

func TestProfitabilityRankingLimitKeepsCompleteFinancialTotals(t *testing.T) {
	f := profitFixture(t)
	meta := reportTestMeta()
	meta.CurrencyDecimals = 2
	id := f.order(t, "salon", "205", "205")
	f.payment(t, id, "205", "cash", "2026-11-01T08:00:00Z")
	f.exec(t, `WITH lines AS (
   INSERT INTO order_items(organization_id,order_id,name,qty,unit_price)
   SELECT $1,$2,'Plato '||n,1,1 FROM generate_series(1,205) n RETURNING id
 ) INSERT INTO order_item_cost_snapshots SELECT id,$1,$3,'Platos',0.25 FROM lines`, f.s.OrganizationID, id, f.s.LocationID)
	r, err := f.repo.ProfitabilityReport(f.ctx, f.s, meta)
	if err != nil || len(r.Products) != 200 || r.Summary.ProductCount != 205 || r.Summary.SalesNet != "205.00" || r.Summary.RecordedCost != "51.25" || len(r.Categories) != 1 || r.Categories[0].SalesNet != "205.00" {
		t.Fatalf("ranking truncated totals: %+v %v", r, err)
	}
}
