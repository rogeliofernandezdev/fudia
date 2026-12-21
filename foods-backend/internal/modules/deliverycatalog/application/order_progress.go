package application

import (
	"context"
	"errors"
	"strconv"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
)

type OrderProgressRepository interface {
	OrderProgress(context.Context, string, int64) (domain.OrderProgressWork, error)
	StartOrderProgress(context.Context, string, int64, int64, int64) (bool, error)
	RecordOrderProgress(context.Context, string, int64, string, string) error
}
type orderProgressSender interface {
	UpdateOrderProgress(context.Context, domain.OrderProgress) (domain.StockResult, int, error)
}

func (s *Service) WithOrderProgress(repo OrderProgressRepository) *Service {
	s.orderProgress = repo
	return s
}
func (s *Service) ProcessOrderProgress(ctx context.Context, task domain.OrderProgressTask) error {
	revision, err := strconv.ParseInt(task.Version, 10, 64)
	if !idPattern.MatchString(task.ReceiptID) || err != nil || revision < 1 || s.orderProgress == nil {
		return apperror.New(apperror.Invalid, "invalid_external_order_status", "El evento de pedido no es válido.")
	}
	job, err := s.orderProgress.OrderProgress(ctx, task.ReceiptID, revision)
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
	sender, ok := s.client(auth.BasePath, auth.Outbound).(orderProgressSender)
	if !ok {
		return disabled()
	}
	started, err := s.orderProgress.StartOrderProgress(ctx, task.ReceiptID, revision, config.Revision, credentialRevision)
	if err != nil || !started {
		return err
	}
	result, status, err := sender.UpdateOrderProgress(ctx, job.Snapshot)
	state, reason := deliveryAcknowledgement(status, result, task.Version, err)
	if err = s.orderProgress.RecordOrderProgress(ctx, task.ReceiptID, revision, state, reason); err != nil {
		return err
	}
	if state == "retrying" {
		return apperror.New(apperror.Unavailable, "delivery_order_status_retry", "La confirmación del estado está pendiente.")
	}
	return nil
}
