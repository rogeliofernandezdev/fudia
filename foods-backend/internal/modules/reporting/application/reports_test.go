package application

import (
	"context"
	"errors"
	"testing"

	"github.com/foods-platform/foods-backend/internal/modules/reporting/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

type stubReportsRepo struct {
	ctx       context.Context
	caps      domain.ReportCapabilities
	capsErr   error
	meta      domain.ReportMeta
	metaErr   error
	called    domain.ReportKey
	seenCaps  domain.ReportCapabilities
	reportErr error
	salesData domain.SalesReport
	cashData  domain.CashReport
}

func (r *stubReportsRepo) ReportCapabilities(ctx context.Context, _ requestscope.Scope) (domain.ReportCapabilities, error) {
	r.ctx = ctx
	return r.caps, r.capsErr
}

func (r *stubReportsRepo) ReportMeta(_ context.Context, _ requestscope.Scope, f domain.ReportFilter) (domain.ReportMeta, error) {
	m := r.meta
	m.ReportKey = f.Key
	if m.From == "" {
		m.From = f.From
	}
	if m.To == "" {
		m.To = f.To
	}
	m.Channel = f.Channel
	return m, r.metaErr
}

func (r *stubReportsRepo) SalesReport(_ context.Context, _ requestscope.Scope, _ domain.ReportMeta, _ map[string]string) (domain.SalesReport, error) {
	r.called = domain.ReportSales
	return r.salesData, r.reportErr
}

func (r *stubReportsRepo) ProductsReport(_ context.Context, _ requestscope.Scope, _ domain.ReportMeta) (domain.ProductsReport, error) {
	r.called = domain.ReportProducts
	return domain.ProductsReport{}, r.reportErr
}

func (r *stubReportsRepo) WaitersReport(_ context.Context, _ requestscope.Scope, _ domain.ReportMeta) (domain.WaitersReport, error) {
	r.called = domain.ReportWaiters
	return domain.WaitersReport{}, r.reportErr
}

func (r *stubReportsRepo) CashReport(_ context.Context, _ requestscope.Scope, _ domain.ReportMeta, caps domain.ReportCapabilities) (domain.CashReport, error) {
	r.called = domain.ReportCash
	r.seenCaps = caps
	return r.cashData, r.reportErr
}

func (r *stubReportsRepo) CancellationsReport(_ context.Context, _ requestscope.Scope, _ domain.ReportMeta, caps domain.ReportCapabilities, _ map[string]string) (domain.CancellationsReport, error) {
	r.called = domain.ReportCancellations
	r.seenCaps = caps
	return domain.CancellationsReport{}, r.reportErr
}

func (r *stubReportsRepo) InventoryReport(_ context.Context, _ requestscope.Scope, _ domain.ReportMeta, caps domain.ReportCapabilities) (domain.InventoryReport, error) {
	r.called = domain.ReportInventory
	r.seenCaps = caps
	return domain.InventoryReport{}, r.reportErr
}

func (r *stubReportsRepo) CustomersFiscalReport(_ context.Context, _ requestscope.Scope, _ domain.ReportMeta, caps domain.ReportCapabilities) (domain.CustomersFiscalReport, error) {
	r.called = domain.ReportCustomersFiscal
	r.seenCaps = caps
	return domain.CustomersFiscalReport{}, r.reportErr
}

func TestReportRejectsInvalidFiltersBeforeSnapshot(t *testing.T) {
	cases := []struct {
		name, key, from, to, channel string
	}{
		{"invalid key", "unknown", "2026-11-01", "2026-11-10", ""},
		{"bad from", "sales", "01-11-2026", "2026-11-10", ""},
		{"bad to", "sales", "2026-11-01", "2026/11/10", ""},
		{"from after to", "sales", "2026-11-15", "2026-11-10", ""},
		{"range exceeds 366 days", "sales", "2025-01-01", "2026-01-03", ""},
		{"invalid channel", "sales", "2026-11-01", "2026-11-10", "rappi"},
	}
	svc := New(nil, nil, nil).WithReports(&stubReportsRepo{})
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := svc.Report(context.Background(), requestscope.Scope{}, tc.key, tc.from, tc.to, tc.channel)
			var problem *apperror.Error
			if !errors.As(err, &problem) || problem.Kind != apperror.Invalid || problem.Code != "invalid_report_filter" {
				t.Fatalf("expected invalid_report_filter, got %v", err)
			}
		})
	}
}

func TestReportEnforcesPerReportCapabilities(t *testing.T) {
	tx := &reportTx{ctx: context.Background()}
	work := &reportWork{tx: tx}
	repo := &stubReportsRepo{
		caps: domain.ReportCapabilities{
			Modules: map[string]bool{"reportes": true},
		},
	}
	svc := New(nil, work, nil).WithReports(repo)
	_, err := svc.Report(context.Background(), requestscope.Scope{}, "cash", "2026-11-01", "2026-11-10", "")
	var problem *apperror.Error
	if !errors.As(err, &problem) || problem.Kind != apperror.Forbidden || problem.Code != "report_forbidden" {
		t.Fatalf("expected report_forbidden, got %v", err)
	}
	if tx.committed || !tx.rolledBack {
		t.Fatal("forbidden report should roll back read transaction")
	}
}

func TestReportRunsInReadOnlyRepeatableReadSnapshot(t *testing.T) {
	tx := &reportTx{ctx: context.WithValue(context.Background(), struct{}{}, "report-snap")}
	work := &reportWork{tx: tx}
	repo := &stubReportsRepo{
		caps: domain.ReportCapabilities{
			CashRead:            true,
			CashExpectedVisible: false,
			Modules:             map[string]bool{"reportes": true, "caja": true},
		},
		cashData: domain.CashReport{Summary: domain.CashReportSummary{CashExpectedVisible: false}},
	}
	svc := New(nil, work, nil).WithReports(repo)
	env, err := svc.Report(context.Background(), requestscope.Scope{}, "cash", "2026-11-01", "2026-11-30", "")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if repo.ctx != tx.ctx || !work.options.ReadOnly || !work.options.RepeatableRead {
		t.Fatal("report did not execute inside ReadOnly RepeatableRead snapshot")
	}
	if repo.called != domain.ReportCash || env.Cash == nil {
		t.Fatalf("expected cash report, got called=%s cash=%v", repo.called, env.Cash)
	}
	if repo.seenCaps.CashExpectedVisible {
		t.Fatal("expected CashExpectedVisible=false to be passed through")
	}
	if !tx.committed || !tx.rolledBack {
		t.Fatal("transaction was not finalized")
	}
}

func TestReportCapabilitiesMatrix(t *testing.T) {
	admin := domain.ReportCapabilities{PlatformAdmin: true}
	for _, key := range []domain.ReportKey{
		domain.ReportSales, domain.ReportProducts, domain.ReportWaiters,
		domain.ReportCash, domain.ReportCancellations, domain.ReportInventory, domain.ReportCustomersFiscal,
	} {
		if !admin.CanOpen(key) {
			t.Fatalf("platform admin should open %s", key)
		}
	}

	inventoryOnly := domain.ReportCapabilities{
		InventoryRead: true,
		Modules:       map[string]bool{"reportes": true, "kardex": true},
	}
	if !inventoryOnly.CanOpen(domain.ReportInventory) || !inventoryOnly.CanReadInventory() || inventoryOnly.CanReadPurchases() {
		t.Fatal("unexpected inventory/kardex capabilities")
	}

	fiscalOnly := domain.ReportCapabilities{
		OrdersRead: true,
		Modules:    map[string]bool{"reportes": true, "facturacion": true},
	}
	if !fiscalOnly.CanOpen(domain.ReportCustomersFiscal) || !fiscalOnly.CanReadFiscal() || fiscalOnly.CanReadCustomers() {
		t.Fatal("unexpected fiscal-only capabilities")
	}
}

func (r *stubReportsRepo) ProfitabilityReport(_ context.Context, _ requestscope.Scope, _ domain.ReportMeta) (domain.ProfitabilityReport, error) {
	r.called = domain.ReportProfitability
	return domain.ProfitabilityReport{}, r.reportErr
}

func TestProfitabilityRequiresSalesAndCostAccess(t *testing.T) {
	caps := domain.ReportCapabilities{OrdersRead: true, InventoryRead: true, Modules: map[string]bool{"reportes": true, "recetas": true, "inventario": true}}
	if !caps.CanOpen(domain.ReportProfitability) {
		t.Fatal("full access denied")
	}
	caps.InventoryRead = false
	if caps.CanOpen(domain.ReportProfitability) {
		t.Fatal("sales-only user can read costs")
	}
	caps.InventoryRead = true
	caps.Modules["recetas"] = false
	if caps.CanOpen(domain.ReportProfitability) {
		t.Fatal("missing recipes module allowed")
	}
	tx := &reportTx{ctx: context.Background()}
	repo := &stubReportsRepo{caps: domain.ReportCapabilities{PlatformAdmin: true}}
	out, err := New(nil, &reportWork{tx: tx}, nil).WithReports(repo).Report(context.Background(), requestscope.Scope{}, "profitability", "2026-12-01", "2026-12-03", "")
	if err != nil || out.Profitability == nil || repo.called != domain.ReportProfitability {
		t.Fatalf("report: %+v %v", out, err)
	}
	if _, problem := domain.ParseReportFilter("profitability", "2026-12-01", "2026-12-03", "salon"); problem == "" {
		t.Fatal("profitability accepted a channel while losses are local-wide")
	}
}

func TestReportServiceTypesUseBackendCatalogAndLegacyAlias(t *testing.T) {
	filter, problem := domain.ParseReportFilter("sales", "2026-12-01", "2026-12-03", "whatsapp")
	if problem != "" || filter.Channel != "salon" {
		t.Fatalf("legacy origin: %+v %s", filter, problem)
	}
	repo := &stubReportsRepo{caps: domain.ReportCapabilities{PlatformAdmin: true}}
	out, err := New(nil, &reportWork{tx: &reportTx{ctx: context.Background()}}, nil).WithReports(repo).Report(context.Background(), requestscope.Scope{}, "sales", "2026-12-01", "2026-12-03", "")
	if err != nil {
		t.Fatal(err)
	}
	if len(out.Meta.ChannelOptions) != 3 || out.Meta.ChannelOptions[0].Value != "salon" || out.Meta.ChannelOptions[1].Label != "Recojo en local" || out.Meta.ChannelOptions[2].Value != "delivery" {
		t.Fatalf("service types: %+v", out.Meta.ChannelOptions)
	}
}
