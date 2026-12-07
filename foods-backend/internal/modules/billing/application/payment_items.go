package application

import (
	"context"
	"github.com/foods-platform/foods-backend/internal/modules/billing/domain"
	einvoicing "github.com/foods-platform/foods-backend/internal/modules/einvoicing/contracts"
	ordercontracts "github.com/foods-platform/foods-backend/internal/modules/orders/contracts"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"math/big"
	"strconv"
)

func hasItemPayments(payments []domain.PaymentView) bool {
	for _, p := range payments {
		net, _ := strconv.ParseFloat(p.NetAmount, 64)
		if net > 0 && len(p.Items) > 0 {
			return true
		}
	}
	return false
}
func payableOrderItems(order ordercontracts.Order, payments []domain.PaymentView) ([]domain.PayableItem, string) {
	items := make([]domain.PayableItem, 0, len(order.Items))
	sum := new(big.Rat)
	fee, ok := new(big.Rat).SetString(order.DeliveryFee)
	if order.DeliveryFee == "" {
		fee = new(big.Rat)
		ok = true
	}
	if !ok || fee.Sign() != 0 {
		return items, "Esta cuenta incluye delivery. Cobra el saldo de la cuenta."
	}
	for _, item := range order.Items {
		qty, okQty := new(big.Rat).SetString(item.Qty)
		price, okPrice := new(big.Rat).SetString(item.UnitPrice)
		if !okQty || !okPrice {
			return items, "No pudimos comprobar las cantidades del pedido."
		}
		line, _ := new(big.Rat).SetString(new(big.Rat).Mul(qty, price).FloatString(2))
		sum.Add(sum, line)
		items = append(items, domain.PayableItem{OrderItemID: item.ID, Name: item.Name, Qty: item.Qty, UnitPrice: item.UnitPrice})
	}
	total, ok := new(big.Rat).SetString(order.Total)
	if !ok || len(items) == 0 || sum.Cmp(total) != 0 {
		return items, "El detalle de productos no coincide con el total de esta cuenta."
	}
	available, err := domain.RemainingPaymentItems(items, payments)
	if err == domain.ErrUnallocatedPayments {
		return []domain.PayableItem{}, "Esta cuenta ya tiene pagos por monto. Cobra el saldo pendiente."
	}
	if err != nil {
		return []domain.PayableItem{}, "No pudimos comprobar los productos pendientes de pago."
	}
	return available, ""
}

// The caller holds the order lock. History and selected quantities are checked
// in that transaction; all prices and receipt snapshots come from the server.
func (a *Payments) preparePaymentItems(ctx context.Context, s scope, in domain.PaymentInput, paid float64) ([]domain.PaymentItem, error) {
	if len(in.Items) == 0 && paid <= 0 {
		return nil, nil
	}
	history := []domain.PaymentView{}
	if paid > 0 {
		var err error
		history, err = a.repo.OrderPayments(ctx, s, in.OrderID)
		if err != nil {
			return nil, paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos comprobar los productos cobrados.")
		}
	}
	if len(in.Items) == 0 && !hasItemPayments(history) {
		return nil, nil
	}
	if in.DepositPaymentID != "" {
		return nil, paymentFailure(apperror.Conflict, "item_payment_with_deposit", "Para descontar una garantía, cobra la cuenta completa antes de dividir por productos.")
	}
	order, err := a.orders.PaymentOrder(ctx, s, in.OrderID)
	if err != nil {
		return nil, err
	}
	available, issue := payableOrderItems(order, history)
	if issue != "" {
		return nil, paymentFailure(apperror.Conflict, "item_payment_unavailable", issue)
	}
	selected := in.Items
	if len(selected) == 0 {
		for _, item := range available {
			qty, _ := new(big.Rat).SetString(item.RemainingQty)
			if qty.Sign() > 0 {
				selected = append(selected, domain.PaymentItemInput{OrderItemID: item.OrderItemID, Qty: item.RemainingQty})
			}
		}
	}
	items, err := domain.SelectPaymentItems(available, selected, strconv.FormatFloat(in.Amount, 'f', -1, 64))
	if err != nil {
		return nil, paymentFailure(apperror.Conflict, "payment_items_changed", "Revisa los productos y cantidades: el total debe coincidir y no pueden estar pagados.")
	}
	return items, nil
}

func itemReceiptSummary(base domain.PaymentReceiptSummary, identity domain.PaymentReceiptContext, p domain.PaymentView) *domain.PaymentReceiptSummary {
	out := base
	out.CustomerDocumentType = ""
	out.CustomerDocumentNumber = ""
	out.AmountInWords = einvoicing.AmountInWords(identity.Country, p.Amount, identity.Currency)
	out.NetAmount, out.TaxAmount = "", ""
	if base.TaxRate != "" {
		out.NetAmount, out.TaxAmount, _ = domain.SplitIncludedTax(p.Amount, base.TaxRate)
	}
	return &out
}
