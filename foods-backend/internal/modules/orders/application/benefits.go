package application

import (
	"context"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
)

// Billing owns the adjustment documents; Orders owns its monetary aggregate
// and the explicit zero-charge completion. The caller owns the transaction.
type benefitRepository interface {
	SetBenefitTotals(context.Context, scope, string, string, string) error
	MarkCourtesyClosed(context.Context, scope, string) error
}

func (a *Orders) SetBenefitTotalsInTx(ctx context.Context, s scope, id, discount, courtesy string) error {
	repo, ok := a.repo.(benefitRepository)
	if !ok {
		return orderFailure(apperror.Unavailable, "benefits_unavailable", "No pudimos actualizar los beneficios del pedido.")
	}
	return repo.SetBenefitTotals(ctx, s, id, discount, courtesy)
}
func (a *Orders) CloseCourtesyInTx(ctx context.Context, s scope, id string) error {
	total, status, salon, err := a.repo.LockPaidCompletion(ctx, s, id)
	if err != nil {
		return err
	}
	if total != 0 || status == "cancelado" {
		return orderFailure(apperror.Conflict, "courtesy_not_closable", "La cuenta todavía tiene saldo pendiente.")
	}
	if salon {
		if err = a.RequireDelivered(ctx, s, id, status); err != nil {
			return err
		}
	} else {
		pending, e := a.repo.CompletionPending(ctx, s, id)
		if e != nil {
			return e
		}
		if pending {
			return orderFailure(apperror.Conflict, "items_not_ready", "Todavía hay productos en preparación.")
		}
		if _, err = a.repo.DeliverPaidItems(ctx, s, id); err != nil {
			return err
		}
	}
	repo, ok := a.repo.(benefitRepository)
	if !ok {
		return orderFailure(apperror.Unavailable, "benefits_unavailable", "No pudimos cerrar la cortesía.")
	}
	if err = repo.MarkCourtesyClosed(ctx, s, id); err != nil {
		return err
	}
	if a.reservations != nil {
		return a.reservations.CompleteTable(ctx, s, id)
	}
	return nil
}
