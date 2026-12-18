package application

import (
	"context"
	"errors"
	"math"
	"strconv"
	"strings"

	"github.com/foods-platform/foods-backend/internal/modules/orders/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/idempotency"
)

type CancelItemInput struct {
	Reason string `json:"reason"`
}

// CancelItemState agrupa el estado bloqueado del pedido y de la línea objetivo
// en un solo viaje de red antes de decidir la cancelación por plato.
type CancelItemState struct {
	Order            domain.Order
	ItemFound        bool
	ItemName         string
	ItemQty          float64
	ItemUnitPrice    float64
	ItemCount        int
	ItemStarted      bool
	ItemHasPayments  bool
	OrderHasBenefits bool
	NetPaid          float64
	PartnerAssigned  bool
}

// CancelItem retira una línea puntual del pedido mientras ningún componente suyo
// haya entrado en preparación ni se haya entregado. Devuelve automáticamente su
// consumo de stock/porciones/lotes/receta, recalcula totales y sincroniza cocina.
func (a *Orders) CancelItem(ctx context.Context, s scope, orderID, itemID string, in CancelItemInput) (domain.Order, error) {
	var result domain.Order
	in.Reason = strings.TrimSpace(in.Reason)
	if len([]rune(in.Reason)) > 240 {
		return result, orderFailure(apperror.Invalid, "invalid_reason", "El motivo no puede superar 240 caracteres.")
	}
	tx, err := idempotency.Begin[domain.Order](ctx, a.work, s, "orders.item.cancel:"+orderID+":"+itemID, in)
	if err != nil {
		return result, err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return tx.Result, nil
	}

	state, err := a.repo.LockCancelItemState(tx.Context(), s, orderID, itemID)
	if errors.Is(err, ErrNotFound) {
		return result, orderFailure(apperror.NotFound, "order_not_found", "El pedido no existe en este local.")
	}
	if err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos validar el pedido.")
	}
	o := state.Order
	if err = validateServiceOrder(s, o); err != nil {
		return result, err
	}
	if o.BillClosedAt != "" {
		return result, orderFailure(apperror.Conflict, "order_bill_closed", "La cuenta está por cobrar. No se pueden cancelar productos después de cerrarla.")
	}
	if o.Status == "en_camino" || (o.Channel == "delivery" && state.PartnerAssigned) {
		return result, orderFailure(apperror.Conflict, "delivery_in_progress_not_cancellable", "El pedido ya está en proceso de entrega. No se pueden cancelar productos.")
	}
	if !state.ItemFound {
		return result, orderFailure(apperror.NotFound, "order_item_not_found", "El producto no existe en este pedido.")
	}
	if state.ItemStarted {
		return result, orderFailure(apperror.Conflict, "item_already_started", "Este producto ya entró en preparación o fue entregado. No se puede cancelar.")
	}
	if state.ItemCount <= 1 {
		return result, orderFailure(apperror.Conflict, "last_order_item", "Es el único producto de la cuenta. Cancela el pedido completo.")
	}
	if state.ItemHasPayments {
		return result, orderFailure(apperror.Conflict, "item_has_payments", "Este producto ya está incluido en un cobro. Devuelve primero el pago en Caja.")
	}
	if state.OrderHasBenefits {
		return result, orderFailure(apperror.Conflict, "order_has_benefits", "Anula primero los descuentos o cortesías aplicados antes de cancelar un producto.")
	}
	currentSubtotal, _ := strconv.ParseFloat(o.Subtotal, 64)
	deliveryFee, _ := strconv.ParseFloat(o.DeliveryFee, 64)
	nextSubtotal := math.Max(0, currentSubtotal-state.ItemQty*state.ItemUnitPrice)
	nextTotal := nextSubtotal + deliveryFee
	if state.NetPaid > nextTotal+0.00001 {
		return result, orderFailure(apperror.Conflict, "refund_required_before_cancel", "El pago registrado supera el nuevo saldo. Devuelve primero el excedente en Caja.")
	}

	previousUsage, err := a.repo.QuantityUsage(tx.Context(), s, o.ID)
	if err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos cargar las cantidades del pedido.")
	}
	previousRecipeUsage, err := a.stock.NetRecipeUsage(tx.Context(), s, o.ID)
	if err != nil {
		return result, orderFailure(apperror.Unavailable, "recipe_inventory_unavailable", "No pudimos cargar el consumo de recetas del pedido.")
	}

	if err = a.repo.DeleteOrderItemAndSync(tx.Context(), s, o.ID, itemID, state.ItemName, state.ItemQty, in.Reason); err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos cancelar el producto.")
	}

	nextUsage, err := a.repo.QuantityUsage(tx.Context(), s, o.ID)
	if err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos recalcular las cantidades del pedido.")
	}
	costProducts := make(map[string]float64, len(previousUsage)+len(nextUsage))
	for productID := range previousUsage {
		costProducts[productID] = 0
	}
	for productID := range nextUsage {
		costProducts[productID] = 0
	}
	if err = a.stock.LockOrderCostProducts(tx.Context(), s, costProducts); err != nil {
		return result, err
	}
	if quantityErr := a.stock.ApplyOrderQuantityDelta(tx.Context(), s, o.ID, domain.QuantityUsageDelta(previousUsage, nextUsage), "sale_reversal"); quantityErr != nil {
		return result, quantityErr
	}
	nextRecipeProducts, err := a.repo.RecipeProductUsage(tx.Context(), s, o.ID)
	if err != nil {
		return result, orderFailure(apperror.Unavailable, "recipe_inventory_unavailable", "No pudimos recalcular los insumos del pedido.")
	}
	nextRecipeUsage, err := a.stock.DesiredRecipeUsage(tx.Context(), s, nextRecipeProducts)
	if err != nil {
		return result, orderFailure(apperror.Unavailable, "recipe_inventory_unavailable", "No pudimos validar el consumo de recetas.")
	}
	if quantityErr := a.stock.ApplyRecipeUsageDelta(tx.Context(), s, o.ID, domain.QuantityUsageDelta(previousRecipeUsage, nextRecipeUsage)); quantityErr != nil {
		return result, quantityErr
	}
	if costErr := a.stock.CaptureOrderCosts(tx.Context(), s, o.ID); costErr != nil {
		return result, costErr
	}

	closed, err := a.CompleteDeliveredAccount(tx.Context(), s, o.ID)
	if err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos actualizar el estado de la cuenta.")
	}
	result, err = a.Get(tx.Context(), s, o.ID)
	if err != nil {
		return domain.Order{}, err
	}
	if err = tx.CommitResult(ctx, result); err != nil {
		return domain.Order{}, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos confirmar la cancelación del producto.")
	}
	if closed {
		_ = a.audit.Record(ctx, s, "order.completed", "order", o.ID)
	}
	return result, nil
}
