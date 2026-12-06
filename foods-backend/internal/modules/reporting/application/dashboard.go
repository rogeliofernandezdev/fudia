package application

import (
	"context"
	"errors"
	menucontracts "github.com/foods-platform/foods-backend/internal/modules/menu/contracts"
	ordercontracts "github.com/foods-platform/foods-backend/internal/modules/orders/contracts"
	"github.com/foods-platform/foods-backend/internal/modules/reporting/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
)

type Stage uint8

const (
	Summary Stage = iota
	Hourly
	Products
	Operations
	Insights
)

type ReportError struct {
	Stage Stage
	Cause error
}

func (e *ReportError) Error() string { return e.Cause.Error() }
func (e *ReportError) Unwrap() error { return e.Cause }

type Repository interface {
	Dashboard(context.Context, requestscope.Scope, domain.DashboardPeriod, bool, map[string]string) (domain.Dashboard, error)
}
type Authorizer interface {
	CashExpectedVisible(context.Context, requestscope.Scope) (bool, error)
}
type Service struct {
	repo        Repository
	reports     ReportsRepository
	reportSlots chan struct{}
	work        unitofwork.Manager
	authorizer  Authorizer
	photos      menucontracts.ProductPhotos
}

func New(repo Repository, work unitofwork.Manager, authorizer Authorizer) *Service {
	return &Service{repo: repo, work: work, authorizer: authorizer, reportSlots: make(chan struct{}, 2)}
}

// WithProductPhotos lets «Lo más vendido» show the catalogue photo of each
// product («Destacados de hoy»). Without it the dashboard keeps the stored URL.
func (s *Service) WithProductPhotos(photos menucontracts.ProductPhotos) *Service {
	s.photos = photos
	return s
}
func (s *Service) Dashboard(ctx context.Context, scope requestscope.Scope, key string) (domain.Dashboard, error) {
	var out domain.Dashboard
	period, ok := domain.DashboardPeriodByKey(key)
	if !ok {
		return out, apperror.New(apperror.Invalid, "invalid_period", "El periodo del resumen no es válido.")
	}
	visible, permissionErr := s.authorizer.CashExpectedVisible(ctx, scope)
	if permissionErr != nil {
		visible = false
	}
	tx, err := s.work.Begin(ctx, unitofwork.Options{ReadOnly: true, RepeatableRead: true})
	if err != nil {
		return out, apperror.New(apperror.Unavailable, "dashboard_unavailable", "No pudimos calcular el resumen operativo.")
	}
	defer tx.Rollback(ctx)
	labels := map[string]string{}
	for _, v := range ordercontracts.Channels {
		labels[v["value"]] = v["label"]
	}
	out, err = s.repo.Dashboard(tx.Context(), scope, period, visible, labels)
	if err != nil {
		message := "No pudimos calcular el resumen operativo."
		var failure *ReportError
		if errors.As(err, &failure) {
			switch failure.Stage {
			case Hourly:
				message = "No pudimos cargar las ventas por hora."
			case Products:
				message = "No pudimos cargar los productos vendidos."
			case Operations:
				message = "No pudimos calcular el estado del restaurante."
			case Insights:
				message = "No pudimos calcular las tendencias de ventas."
			}
		}
		return out, apperror.New(apperror.Unavailable, "dashboard_unavailable", message)
	}
	if err = tx.Commit(ctx); err != nil {
		return out, apperror.New(apperror.Unavailable, "dashboard_unavailable", "No pudimos completar el resumen operativo.")
	}
	s.attachProductPhotos(ctx, scope, out.TopProducts)
	return out, nil
}

// attachProductPhotos signs the best sellers' photos after the snapshot closes:
// signing is remote I/O and must not hold the read-only transaction. Photos are
// optional, so a storage outage keeps the stored URL (or none) instead of
// failing the dashboard.
func (s *Service) attachProductPhotos(ctx context.Context, scope requestscope.Scope, products []map[string]any) {
	if s.photos == nil || len(products) == 0 {
		return
	}
	ids := make([]string, 0, len(products))
	for _, product := range products {
		if id, ok := product["productId"].(*string); ok && id != nil && *id != "" {
			ids = append(ids, *id)
		}
	}
	if len(ids) == 0 {
		return
	}
	photos, _ := s.photos.ProductPhotos(ctx, scope, ids)
	for _, product := range products {
		if id, ok := product["productId"].(*string); ok && id != nil {
			if url, found := photos[*id]; found {
				product["imageUrl"] = &url
			}
		}
	}
}
