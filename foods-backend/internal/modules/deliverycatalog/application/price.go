package application

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

type PriceRepository interface {
	QueuePrice(context.Context, requestscope.Scope, string, string, string, int64) error
	PriceWork(context.Context, string, int64) (domain.PriceWork, error)
	StartPriceAttempt(context.Context, string, int64, int64, int64) (bool, error)
	RecordPriceAttempt(context.Context, string, int64, string, string) error
}

type BatchPriceRepository interface {
	QueuePrices(context.Context, requestscope.Scope, string, []domain.BatchPriceItem, int64) ([]domain.Publication, []domain.PriceTask, error)
}

type priceSender interface {
	UpdatePrice(context.Context, domain.PriceSnapshot) (domain.StockResult, int, error)
}

func (s *Service) WithPrices(repo PriceRepository) *Service { s.prices = repo; return s }

func (s *Service) UpdatePrice(ctx context.Context, scope requestscope.Scope, id, publication, price string) error {
	link, err := s.scopedConnection(ctx, scope, id)
	if err != nil {
		return err
	}
	if !idPattern.MatchString(publication) || !link.Active || link.Verification == nil || link.Verification.Contract == nil ||
		!slices.Contains(link.Verification.Contract.Operations, domain.CapabilityPrice) || s.prices == nil {
		return apperror.New(apperror.Conflict, "delivery_price_disabled", "Verifica primero la capacidad de actualizar precios del proveedor.")
	}
	config, _, err := s.activeProvider(ctx, link.Provider)
	if err != nil {
		return err
	}
	normalized, ok := normalizeDeliveryPrice(strings.TrimSpace(price), config.PriceStepCents)
	if !ok {
		return apperror.New(apperror.Invalid, "invalid_delivery_price_step",
			fmt.Sprintf("El precio para %s debe ser múltiplo de %.2f.", config.Name, float64(config.PriceStepCents)/100))
	}
	if !s.queued {
		if batchRepo, ok := s.prices.(BatchPriceRepository); ok {
			updated, tasks, err := batchRepo.QueuePrices(ctx, scope, id, []domain.BatchPriceItem{{PublicationID: publication, AppPrice: normalized}}, config.Revision)
			if err != nil {
				return verificationError(err)
			}
			if len(updated) == 0 {
				return verificationError(domain.ErrNotFound)
			}
			for _, task := range tasks {
				_ = s.ProcessPrice(ctx, task)
			}
			return nil
		}
		return apperror.New(apperror.Conflict, "delivery_price_disabled", "Verifica primero la capacidad de actualizar precios del proveedor.")
	}
	err = s.prices.QueuePrice(ctx, scope, id, publication, normalized, config.Revision)
	return verificationError(err)
}

func (s *Service) UpdatePricesBatch(ctx context.Context, scope requestscope.Scope, id string, rawItems []domain.BatchPriceItem) (domain.BatchPriceResult, error) {
	if !idPattern.MatchString(id) || len(rawItems) == 0 || len(rawItems) > maxBatchPublications {
		return domain.BatchPriceResult{}, apperror.New(apperror.Invalid, "invalid_delivery_price", "Selecciona entre 1 y 200 precios válidos para actualizar.")
	}
	link, err := s.scopedConnection(ctx, scope, id)
	if err != nil {
		return domain.BatchPriceResult{}, err
	}
	if !link.Active || link.Verification == nil || link.Verification.Contract == nil ||
		!slices.Contains(link.Verification.Contract.Operations, domain.CapabilityPrice) || s.prices == nil {
		return domain.BatchPriceResult{}, apperror.New(apperror.Conflict, "delivery_price_disabled", "Verifica primero la capacidad de actualizar precios del proveedor.")
	}
	batchRepo, ok := s.prices.(BatchPriceRepository)
	if !ok {
		return domain.BatchPriceResult{}, disabled()
	}
	config, _, err := s.activeProvider(ctx, link.Provider)
	if err != nil {
		return domain.BatchPriceResult{}, err
	}
	seen := make(map[string]struct{}, len(rawItems))
	valid := make([]domain.BatchPriceItem, 0, len(rawItems))
	skipped := []domain.BatchPriceFailure{}
	for _, entry := range rawItems {
		pubID := strings.TrimSpace(entry.PublicationID)
		if !idPattern.MatchString(pubID) {
			return domain.BatchPriceResult{}, apperror.New(apperror.Invalid, "invalid_delivery_price", "Selecciona publicaciones válidas para actualizar.")
		}
		if _, exists := seen[pubID]; exists {
			continue
		}
		seen[pubID] = struct{}{}
		normalized, ok := normalizeDeliveryPrice(strings.TrimSpace(entry.AppPrice), config.PriceStepCents)
		if !ok {
			skipped = append(skipped, domain.BatchPriceFailure{
				PublicationID: pubID,
				Code:          "invalid_delivery_price_step",
				Message:       fmt.Sprintf("El precio para %s debe ser múltiplo de %.2f.", config.Name, float64(config.PriceStepCents)/100),
			})
			continue
		}
		valid = append(valid, domain.BatchPriceItem{PublicationID: pubID, AppPrice: normalized})
	}
	if len(valid) == 0 {
		return domain.BatchPriceResult{Updated: []domain.Publication{}, Skipped: skipped}, nil
	}
	updated, tasks, err := batchRepo.QueuePrices(ctx, scope, id, valid, config.Revision)
	if err != nil {
		return domain.BatchPriceResult{}, verificationError(err)
	}
	updatedByID := make(map[string]int, len(updated))
	for i, pub := range updated {
		updatedByID[pub.ID] = i
	}
	for _, entry := range valid {
		if _, found := updatedByID[entry.PublicationID]; !found {
			skipped = append(skipped, domain.BatchPriceFailure{
				PublicationID: entry.PublicationID,
				Code:          "delivery_publication_not_found",
				Message:       "La publicación no está confirmada o no admite actualización de precio.",
			})
		}
	}
	if !s.queued {
		for _, task := range tasks {
			if err := s.ProcessPrice(ctx, task); err == nil {
				if idx, ok := updatedByID[task.PublicationID]; ok {
					if refreshed, readErr := s.repo.Publication(ctx, task.PublicationID); readErr == nil {
						updated[idx] = refreshed
					}
				}
			}
		}
	}
	return domain.BatchPriceResult{Updated: updated, Skipped: skipped}, nil
}

func (s *Service) ProcessPrice(ctx context.Context, task domain.PriceTask) error {
	revision, err := strconv.ParseInt(task.Version, 10, 64)
	if !idPattern.MatchString(task.PublicationID) || err != nil || revision < 1 || s.prices == nil {
		return apperror.New(apperror.Invalid, "invalid_delivery_price", "El trabajo de precio no es válido.")
	}
	job, err := s.prices.PriceWork(ctx, task.PublicationID, revision)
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
	sender, ok := s.client(auth.BasePath, auth.Outbound).(priceSender)
	if !ok {
		return disabled()
	}
	started, err := s.prices.StartPriceAttempt(ctx, task.PublicationID, revision, config.Revision, credentialRevision)
	if err != nil || !started {
		return err
	}
	result, status, err := sender.UpdatePrice(ctx, job.Snapshot)
	state, reason := deliveryAcknowledgement(status, result, task.Version, err)
	if err = s.prices.RecordPriceAttempt(ctx, task.PublicationID, revision, state, reason); err != nil {
		return err
	}
	if state == "retrying" {
		return apperror.New(apperror.Unavailable, "delivery_price_retry", "La confirmación del precio sigue pendiente.")
	}
	return nil
}
