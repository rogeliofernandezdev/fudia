package application

import (
	"context"
	"errors"
	"slices"
	"strconv"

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
		!slices.Contains(link.Verification.Contract.Operations, domain.CapabilityPrice) || !s.queued || s.prices == nil {
		return apperror.New(apperror.Conflict, "delivery_price_disabled", "Verifica primero la capacidad de actualizar precios del proveedor.")
	}
	config, _, err := s.activeProvider(ctx, link.Provider)
	if err != nil {
		return err
	}
	if !priceAllowed(price, config.PriceStepCents) {
		return apperror.New(apperror.Invalid, "invalid_delivery_price_step", "Revisa el incremento de precio del proveedor.")
	}
	err = s.prices.QueuePrice(ctx, scope, id, publication, price, config.Revision)
	return verificationError(err)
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
