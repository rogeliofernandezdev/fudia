package application

import (
	"context"
	"time"

	"github.com/foods-platform/foods-backend/internal/platform/apperror"
)

const (
	reportQueueBudget     = 250 * time.Millisecond
	reportExecutionBudget = 10 * time.Second
	reportRollbackBudget  = 2 * time.Second
)

// WithReportConcurrency configures admission before the service starts serving.
// Slots are acquired before opening a read transaction, so waiting requests
// do not reserve database connections.
func (s *Service) WithReportConcurrency(limit int) *Service {
	s.reportSlots = make(chan struct{}, max(1, limit))
	return s
}

func (s *Service) acquireReportSlot(ctx context.Context) (func(), error) {
	if err := ctx.Err(); err != nil {
		return nil, apperror.Wrap(apperror.Unavailable, "reports_unavailable", "La consulta del informe se interrumpió.", err)
	}
	slots := s.reportSlots
	timer := time.NewTimer(reportQueueBudget)
	defer timer.Stop()
	select {
	case slots <- struct{}{}:
		return func() { <-slots }, nil
	case <-ctx.Done():
		return nil, apperror.Wrap(apperror.Unavailable, "reports_unavailable", "La consulta del informe se interrumpió.", ctx.Err())
	case <-timer.C:
		return nil, apperror.New(apperror.Unavailable, "reports_busy", "Hay varios informes en proceso. Vuelve a intentarlo en unos segundos.")
	}
}
