package application

import (
	"context"
	"errors"
	"math"
	"slices"
	"strconv"
	"strings"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

type StockRepository interface {
	StockWork(context.Context, string, int64) (domain.StockWork, error)
	StartStockAttempt(context.Context, string, int64, int64, int64) (bool, error)
	RecordStockAttempt(context.Context, string, int64, string, string) error
	StockSummary(context.Context, requestscope.Scope, string) (domain.StockSummary, error)
	QueueStock(context.Context, requestscope.Scope, string) error
}

type stockSender interface {
	UpdateStock(context.Context, domain.StockSnapshot) (domain.StockResult, int, error)
}

func (s *Service) WithStock(repo StockRepository) *Service {
	s.stock = repo
	return s
}

func (s *Service) StockSummary(ctx context.Context, scope requestscope.Scope, id string) (domain.StockSummary, error) {
	if s.stock == nil {
		return domain.StockSummary{}, disabled()
	}
	if _, err := s.scopedConnection(ctx, scope, id); err != nil {
		return domain.StockSummary{}, err
	}
	return s.stock.StockSummary(ctx, scope, id)
}

func (s *Service) ProcessStock(ctx context.Context, task domain.StockTask) error {
	revision, err := strconv.ParseInt(task.Version, 10, 64)
	if !idPattern.MatchString(task.PublicationID) || err != nil || revision < 1 {
		return apperror.New(apperror.Invalid, "invalid_delivery_stock_task", "El trabajo de inventario no es válido.")
	}
	if s.stock == nil {
		return disabled()
	}
	job, err := s.stock.StockWork(ctx, task.PublicationID, revision)
	if errors.Is(err, domain.ErrNotFound) {
		return nil
	}
	if err != nil {
		return err
	}
	config, auth, err := s.activeProvider(ctx, job.Provider)
	if err != nil {
		return err
	}
	auth, credentialRevision, err := s.connectionCredentials(ctx, job.LocalConnectionID, config, auth)
	if err != nil {
		return err
	}
	sender, ok := s.client(auth.BasePath, auth.Outbound).(stockSender)
	if !ok {
		return disabled()
	}
	scope := requestscope.Scope{OrganizationID: job.OrganizationID, LocationID: job.LocationID}
	items, err := s.catalog.PublicMenu(ctx, scope, "", job.ProductID)
	if err != nil {
		return err
	}
	snapshot := domain.StockSnapshot{ConnectionID: job.ConnectionID, ProductID: job.ProductID, Version: task.Version}
	if len(items) == 1 && items[0].ProductID == job.ProductID {
		item := items[0]
		snapshot.Available = item.Status == "available" || item.Status == "low"
		if item.Remaining != nil {
			quantity := strings.TrimRight(strings.TrimRight(strconv.FormatFloat(math.Floor(math.Max(0, *item.Remaining)*1e6)/1e6, 'f', 6, 64), "0"), ".")
			snapshot.Quantity = &quantity
			snapshot.Unit = &job.Unit
		}
	}

	started, err := s.stock.StartStockAttempt(ctx, task.PublicationID, job.Revision, config.Revision, credentialRevision)
	if err != nil || !started {
		return err
	}
	result, status, err := sender.UpdateStock(ctx, snapshot)
	state, reason := deliveryAcknowledgement(status, result, snapshot.Version, err)
	if err = s.stock.RecordStockAttempt(ctx, task.PublicationID, job.Revision, state, reason); err != nil {
		return err
	}
	if state == "retrying" {
		return apperror.New(apperror.Unavailable, "delivery_stock_retry", "La confirmación del inventario está pendiente.")
	}
	return nil
}

func (s *Service) RetryStock(ctx context.Context, scope requestscope.Scope, id string) error {
	link, err := s.scopedConnection(ctx, scope, id)
	if err != nil {
		return err
	}
	if !s.queued || s.stock == nil || !link.Active || !link.StockEnabled || link.Verification == nil ||
		link.Verification.Contract == nil || !slices.Contains(link.Verification.Contract.Operations, domain.CapabilityStock) {
		return apperror.New(apperror.Conflict, "delivery_stock_disabled", "Activa la conexión y la sincronización de stock.")
	}
	return s.stock.QueueStock(ctx, scope, id)
}

func deliveryAcknowledgement(status int, result domain.StockResult, version string, err error) (string, string) {
	if err == nil && status == 200 && result.Version == version {
		switch result.Status {
		case "applied", "already_applied":
			return "applied", ""
		case "superseded":
			return "superseded", ""
		}
	}
	state, reason := "retrying", "confirmation_pending"
	switch {
	case status == 0:
		reason = "network"
	case status == 408 || status == 429 || status >= 500:
		reason = "provider_temporary"
	case status >= 300 && status < 500:
		state, reason = "failed", "provider_rejected"
	}
	return state, reason
}
