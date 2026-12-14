package application

import (
	"context"

	billingcontracts "github.com/foods-platform/foods-backend/internal/modules/billing/contracts"
	"github.com/foods-platform/foods-backend/internal/modules/billing/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
)

// PayRegister conecta Fudia Pay con el flujo de cobros existente: el pago
// detectado y asociado se registra con el mismo Create de pagos (turno,
// movimientos de caja, comprobante y cierre de pedido), nunca con una segunda
// lógica de caja.
var _ billingcontracts.PayRegisterer = (*Payments)(nil)

func (a *Payments) PayRegister(ctx context.Context, s scope, in billingcontracts.PayRegisterInput) (billingcontracts.PayRegisterResult, error) {
	if in.Confirm == nil {
		return billingcontracts.PayRegisterResult{}, paymentFailure(apperror.Unavailable, "paydetect_unavailable", "No pudimos asociar el pago.")
	}
	view, err := a.create(ctx, s, domain.PaymentInput{
		OrderID:   in.OrderID,
		Method:    in.Method,
		Amount:    in.Amount,
		Reference: in.Reference,
		ShiftID:   in.ShiftID,
	}, func(txCtx context.Context, id string) error {
		return in.Confirm(txCtx, billingcontracts.PayRegisterResult{PaymentID: id})
	}, nil)
	if err != nil {
		return billingcontracts.PayRegisterResult{}, err
	}
	return billingcontracts.PayRegisterResult{PaymentID: view.ID}, nil
}
