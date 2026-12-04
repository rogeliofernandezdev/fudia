package application

import (
	"context"
	ordercontracts "github.com/foods-platform/foods-backend/internal/modules/orders/contracts"
	"github.com/foods-platform/foods-backend/internal/modules/reporting/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
)

type ReportsRepository interface {
	ProfitabilityReport(context.Context, requestscope.Scope, domain.ReportMeta) (domain.ProfitabilityReport, error)
	ReportCapabilities(context.Context, requestscope.Scope) (domain.ReportCapabilities, error)
	ReportMeta(context.Context, requestscope.Scope, domain.ReportFilter) (domain.ReportMeta, error)
	SalesReport(context.Context, requestscope.Scope, domain.ReportMeta, map[string]string) (domain.SalesReport, error)
	ProductsReport(context.Context, requestscope.Scope, domain.ReportMeta) (domain.ProductsReport, error)
	WaitersReport(context.Context, requestscope.Scope, domain.ReportMeta) (domain.WaitersReport, error)
	CashReport(context.Context, requestscope.Scope, domain.ReportMeta, domain.ReportCapabilities) (domain.CashReport, error)
	CancellationsReport(context.Context, requestscope.Scope, domain.ReportMeta, domain.ReportCapabilities, map[string]string) (domain.CancellationsReport, error)
	InventoryReport(context.Context, requestscope.Scope, domain.ReportMeta, domain.ReportCapabilities) (domain.InventoryReport, error)
	CustomersFiscalReport(context.Context, requestscope.Scope, domain.ReportMeta, domain.ReportCapabilities) (domain.CustomersFiscalReport, error)
}

func (s *Service) WithReports(repo ReportsRepository) *Service {
	s.reports = repo
	return s
}

func (s *Service) Report(ctx context.Context, scope requestscope.Scope, rawKey, rawFrom, rawTo, rawChannel string) (domain.ReportEnvelope, error) {
	var out domain.ReportEnvelope
	filter, problem := domain.ParseReportFilter(rawKey, rawFrom, rawTo, rawChannel)
	if problem != "" {
		return out, apperror.New(apperror.Invalid, "invalid_report_filter", problem)
	}
	if s.reports == nil {
		return out, apperror.New(apperror.Unavailable, "reports_unavailable", "Los informes no están disponibles en este momento.")
	}
	release, err := s.acquireReportSlot(ctx)
	if err != nil {
		return out, err
	}
	defer release()
	ctx, cancel := context.WithTimeout(ctx, reportExecutionBudget)
	defer cancel()
	tx, err := s.work.Begin(ctx, unitofwork.Options{ReadOnly: true, RepeatableRead: true})
	if err != nil {
		return out, apperror.New(apperror.Unavailable, "reports_unavailable", "No pudimos iniciar la consulta del informe.")
	}
	defer func() {
		// A canceled request must still release its database transaction promptly.
		cleanup, stop := context.WithTimeout(context.WithoutCancel(ctx), reportRollbackBudget)
		defer stop()
		_ = tx.Rollback(cleanup)
	}()

	caps, err := s.reports.ReportCapabilities(tx.Context(), scope)
	if err != nil {
		return out, apperror.New(apperror.Unavailable, "reports_unavailable", "No pudimos validar los permisos para este informe.")
	}
	if !caps.CanOpen(filter.Key) {
		return out, apperror.New(apperror.Forbidden, "report_forbidden", "No tienes acceso a este informe en el local activo.")
	}

	meta, err := s.reports.ReportMeta(tx.Context(), scope, filter)
	if err != nil {
		return out, apperror.New(apperror.Unavailable, "reports_unavailable", "No pudimos cargar el contexto del local para el informe.")
	}

	labels := map[string]string{}
	for _, v := range ordercontracts.ServiceChannels {
		labels[v["value"]] = v["label"]
		meta.ChannelOptions = append(meta.ChannelOptions, domain.ReportChannelOption{Value: v["value"], Label: v["label"]})
	}

	out.Meta = meta

	switch filter.Key {
	case domain.ReportProfitability:
		report, err := s.reports.ProfitabilityReport(tx.Context(), scope, meta)
		if err != nil {
			return out, apperror.New(apperror.Unavailable, "reports_unavailable", "No pudimos generar el informe de rentabilidad.")
		}
		out.Profitability = &report
	case domain.ReportSales:
		report, err := s.reports.SalesReport(tx.Context(), scope, meta, labels)
		if err != nil {
			return out, apperror.New(apperror.Unavailable, "reports_unavailable", "No pudimos generar el informe de ventas y medios de pago.")
		}
		out.Sales = &report
	case domain.ReportProducts:
		report, err := s.reports.ProductsReport(tx.Context(), scope, meta)
		if err != nil {
			return out, apperror.New(apperror.Unavailable, "reports_unavailable", "No pudimos generar el informe de productos y categorías.")
		}
		out.Products = &report
	case domain.ReportWaiters:
		report, err := s.reports.WaitersReport(tx.Context(), scope, meta)
		if err != nil {
			return out, apperror.New(apperror.Unavailable, "reports_unavailable", "No pudimos generar el informe de mozos y atención.")
		}
		out.Waiters = &report
	case domain.ReportCash:
		report, err := s.reports.CashReport(tx.Context(), scope, meta, caps)
		if err != nil {
			return out, apperror.New(apperror.Unavailable, "reports_unavailable", "No pudimos generar el informe de caja, turnos y gastos.")
		}
		out.Cash = &report
	case domain.ReportCancellations:
		report, err := s.reports.CancellationsReport(tx.Context(), scope, meta, caps, labels)
		if err != nil {
			return out, apperror.New(apperror.Unavailable, "reports_unavailable", "No pudimos generar el informe de anulaciones y devoluciones.")
		}
		out.Cancellations = &report
	case domain.ReportInventory:
		report, err := s.reports.InventoryReport(tx.Context(), scope, meta, caps)
		if err != nil {
			return out, apperror.New(apperror.Unavailable, "reports_unavailable", "No pudimos generar el informe de inventario y compras.")
		}
		out.Inventory = &report
	case domain.ReportCustomersFiscal:
		report, err := s.reports.CustomersFiscalReport(tx.Context(), scope, meta, caps)
		if err != nil {
			return out, apperror.New(apperror.Unavailable, "reports_unavailable", "No pudimos generar el informe de clientes y comprobantes fiscales.")
		}
		out.CustomersFiscal = &report
	}

	if err = tx.Commit(ctx); err != nil {
		return out, apperror.New(apperror.Unavailable, "reports_unavailable", "No pudimos completar la generación del informe.")
	}
	return out, nil
}
