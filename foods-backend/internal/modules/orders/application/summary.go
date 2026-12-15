package application

import (
	"context"
	"errors"
	"github.com/foods-platform/foods-backend/internal/modules/orders/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
)

func (a *Orders) paymentSummary(ctx context.Context, s scope, o *domain.Order) error {
	paid, err := a.repo.NetPaid(ctx, s, o.ID)
	if err != nil {
		return err
	}
	return domain.ApplyPaymentSummary(o, paid)
}

func (a *Orders) CompleteDeliveredAccount(ctx context.Context, s scope, id string) (bool, error) {
	closed, err := a.repo.CompleteDeliveredAccount(ctx, s, id)
	if err == nil && closed && a.reservations != nil {
		err = a.reservations.CompleteTable(ctx, s, id)
	}
	if err == nil && closed {
		err = a.noticeCompleted(ctx, s, id)
	}
	return closed, err
}
func (a *Orders) PaymentOrder(ctx context.Context, s scope, id string) (domain.Order, error) {
	o, err := a.repo.Record(ctx, s, id)
	if errors.Is(err, ErrNotFound) {
		return o, orderFailure(apperror.NotFound, "order_not_found", "El pedido no existe en este local.")
	}
	if err != nil {
		return o, orderFailure(apperror.Unavailable, "payments_unavailable", "No pudimos cargar el pedido.")
	}
	o.Items, err = a.repo.Items(ctx, s, id, "")
	if err != nil {
		return o, orderFailure(apperror.Unavailable, "payments_unavailable", "No pudimos cargar el detalle del pedido.")
	}
	// Cobro y Venta muestran el estado real de preparación de cada línea, igual que el detalle de pedido.
	o.ServiceItems, err = a.repo.ServiceItems(ctx, s, id)
	if err != nil {
		return o, orderFailure(apperror.Unavailable, "payments_unavailable", "No pudimos cargar el estado de los productos.")
	}
	return o, nil
}
