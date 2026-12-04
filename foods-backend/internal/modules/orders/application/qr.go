package application

import (
	"context"
	"errors"
	"github.com/foods-platform/foods-backend/internal/modules/orders/contracts"
	"github.com/foods-platform/foods-backend/internal/modules/orders/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/idempotency"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
	"strconv"
	"strings"
)

// Backwards-compatible aliases: the integration surface is owned by Orders.
type QROrderInput = contracts.QROrderInput
type TableSubmission = contracts.TableSubmission

// runBeforeCommit runs the caller's hook in the order transaction (txCtx). A
// nil order is reread so the hook sees the persisted totals of an added round.
func (a *Orders) runBeforeCommit(txCtx context.Context, s scope, hook contracts.BeforeCommit, orderID string, order *domain.Order) error {
	if hook == nil {
		return nil
	}
	var current domain.Order
	if order != nil {
		current = *order
	} else {
		var err error
		if current, err = a.repo.Record(txCtx, s, orderID); err != nil {
			return apperror.Wrap(apperror.Unavailable, "order_unavailable", "No pudimos registrar el aviso del pedido.", err)
		}
	}
	if err := hook(txCtx, current); err != nil {
		var failure *apperror.Error
		if errors.As(err, &failure) {
			return err
		}
		return apperror.Wrap(apperror.Unavailable, "order_unavailable", "No pudimos registrar el aviso del pedido.", err)
	}
	return nil
}

func (a *Orders) SubmitTable(ctx context.Context, s scope, tableID string, token string, in QROrderInput) (TableSubmission, error) {
	var result TableSubmission
	in.CustomerName = strings.TrimSpace(in.CustomerName)
	in.CustomerPhone = strings.TrimSpace(in.CustomerPhone)
	in.ConversationID = strings.TrimSpace(in.ConversationID)
	in.RequestID = strings.TrimSpace(in.RequestID)
	if in.RequestID == "" {
		in.RequestID = in.ConversationID
	}
	in.Notes = strings.TrimSpace(in.Notes)
	if len(in.Items) == 0 || len(in.Items) > 50 || len(in.CustomerPhone) > 32 ||
		in.ConversationID == "" || len(in.ConversationID) > 160 || in.RequestID == "" || len(in.RequestID) > 160 || len(in.Notes) > 240 {
		return result, orderFailure(apperror.Invalid, "invalid_order", "Revisa los productos y datos del pedido.")
	}

	tx, err := a.work.Begin(ctx, unitofwork.Options{})
	if err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos iniciar el pedido.")
	}
	defer tx.Rollback(ctx)
	if err = idempotency.CheckPayload(ctx, tx, s, "concierge.table:"+tableID, in.RequestID, in); err != nil {
		return result, err
	}

	var lockedTableID string
	_ = lockedTableID
	err = func() error {
		var err error
		lockedTableID, err = a.repo.LockQRTable(tx.Context(), s, tableID, token)
		return err
	}()
	if errors.Is(err, ErrNotFound) {
		return result, orderFailure(apperror.NotFound, "table_not_found", "La mesa no existe o el QR ya no está activo.")
	}
	if err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos validar la mesa.")
	}

	var existingOrderID string
	err = func() error {
		var err error
		existingOrderID, err = a.repo.QRRequestOrder(tx.Context(), s, tableID, in)
		return err
	}()
	if err == nil {
		var existing domain.Order
		existing, err = a.repo.Record(tx.Context(), s, existingOrderID)
		if err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos recuperar el pedido confirmado.")
		}
		existing.Items, err = a.repo.Items(tx.Context(), s, existing.ID, "")
		if err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos recuperar los productos del pedido.")
		}
		for _, item := range existing.Items {
			if qty, parseErr := strconv.ParseFloat(item.Qty, 64); parseErr == nil {
				existing.ItemCount += int(qty)
			}
		}
		if err = a.paymentSummary(tx.Context(), s, &existing); err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos recuperar el estado del pedido.")
		}
		return TableSubmission{Order: existing}, nil
	}
	if !errors.Is(err, ErrNotFound) {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos validar la idempotencia del pedido.")
	}

	var openOrderID, openStatus, openChannel string
	var openCreatedBy *string
	var openSubtotal, openDeliveryFee float64
	var conciergeOwned bool
	var openBillClosed bool
	err = func() error {
		var err error
		openOrderID, openStatus, openChannel, openSubtotal, openDeliveryFee, openCreatedBy, openBillClosed, conciergeOwned, err = a.repo.LockQRTableOrder(tx.Context(), s, tableID)
		return err
	}()
	if err == nil {
		if openChannel == "whatsapp" {
			if openCreatedBy != nil || !conciergeOwned {
				return result, orderFailure(apperror.Conflict, "table_occupied", "La mesa tiene una comanda abierta de WhatsApp que no pertenece a Fudia Concierge.")
			}
		} else if openChannel != "salon" {
			return result, orderFailure(apperror.Conflict, "table_occupied", "La mesa tiene una comanda abierta gestionada por otro canal.")
		}
		// Con la cuenta cerrada no entran rondas, sea Salón o pedido QR de la mesa.
		if openBillClosed {
			return result, orderFailure(apperror.Conflict, "order_bill_closed", "La cuenta está por cobrar. No se pueden agregar productos después de cerrarla.")
		}
		if _, _, stale, staleErr := a.repo.StaleTableAccount(tx.Context(), s, tableID, domain.TableAccountIdleLimitSeconds); staleErr != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos validar la cuenta de la mesa.")
		} else if stale {
			return result, orderFailure(apperror.Conflict, StaleTableAccountCode, StaleTableAccountMessage)
		}
		if openStatus != "nuevo" && openStatus != "confirmado" && openStatus != "preparando" && openStatus != "listo" && openStatus != "entregado" {
			return result, orderFailure(apperror.Conflict, "concierge_order_not_editable", "La comanda ya no admite nuevas rondas desde Concierge.")
		}
		paid, paidErr := a.repo.NetPaid(tx.Context(), s, openOrderID)
		if paidErr != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos validar los pagos de la comanda.")
		}
		var total float64
		if err = func() error {
			var err error
			total, err = a.repo.QROrderTotal(tx.Context(), s, openOrderID)
			return err
		}(); err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos validar el saldo de la comanda.")
		}
		if paid > 0.00001 && paid+0.00001 >= total {
			return result, orderFailure(apperror.Conflict, "paid_order_not_editable", "La cuenta ya está pagada y no admite consumo adicional.")
		}

		if err = a.ensureRound(tx.Context(), s, openOrderID, openStatus); err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos preparar la trazabilidad de las rondas de cocina.")
		}
		roundID, _, roundErr := a.repo.CreateKitchenRound(tx.Context(), s, openOrderID, "confirmado", "concierge")
		if roundErr != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos abrir la nueva ronda de cocina.")
		}
		prepared, addedSubtotal, preparationErr := a.prepareItems(tx.Context(), s, "", in.Items)
		if preparationErr != nil {
			return result, preparationErr
		}
		if err = a.repo.InsertItems(tx.Context(), s, openOrderID, roundID, prepared); err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos agregar los productos a la comanda.")
		}
		// La ronda del bot queda guardada: Cocina la ve cuando el mozo pulsa «Enviar comanda».
		if _, err = a.repo.HoldRoundItems(tx.Context(), s, openOrderID, roundID); err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos guardar la comanda.")
		}
		if quantityErr := a.stock.ApplyOrderQuantityDelta(tx.Context(), s, openOrderID, domain.PreparedQuantityUsage(prepared), "sale"); quantityErr != nil {
			return result, quantityErr
		}
		recipeUsage, recipeErr := a.stock.DesiredRecipeUsage(tx.Context(), s, domain.PreparedRecipeProductUsage(prepared))
		if recipeErr != nil {
			return result, orderFailure(apperror.Unavailable, "recipe_inventory_unavailable", "No pudimos validar el consumo de recetas.")
		}
		if quantityErr := a.stock.ApplyRecipeUsageDelta(tx.Context(), s, openOrderID, recipeUsage); quantityErr != nil {
			return result, quantityErr
		}
		if costErr := a.stock.CaptureOrderCosts(tx.Context(), s, openOrderID); costErr != nil {
			return result, costErr
		}
		nextSubtotal := openSubtotal + addedSubtotal
		nextTotal := nextSubtotal + openDeliveryFee
		if _, err = a.repo.UpdateQRSubtotal(tx.Context(), s, openOrderID, nextSubtotal, nextTotal); err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos actualizar el total de la comanda.")
		}
		if err = a.syncKitchenStatus(tx.Context(), s, openOrderID); err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos actualizar el estado general de la comanda.")
		}
		// Ronda sobre una comanda abierta: el comensal queda prerregistrado, sin cambiar el cliente de la comanda.
		if _, err = a.repo.RegisterConciergeCustomer(tx.Context(), s, in.CustomerPhone, in.CustomerName); err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos registrar al cliente del pedido.")
		}
		if _, err = a.repo.SaveQRAppendRequest(tx.Context(), s, tableID, in, openOrderID, roundID); err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos registrar la idempotencia del pedido.")
		}
		if _, err = a.repo.AuditQRAppend(tx.Context(), s, tableID, in, openOrderID, openChannel); err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos registrar la trazabilidad del pedido.")
		}
		if err = a.runBeforeCommit(tx.Context(), s, in.BeforeCommit, openOrderID, nil); err != nil {
			return result, err
		}
		if err = tx.Commit(ctx); err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos confirmar los productos adicionales.")
		}

		var out domain.Order
		out, err = a.repo.Record(ctx, s, openOrderID)
		if err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos recuperar la comanda actualizada.")
		}
		out.Items, err = a.repo.Items(ctx, s, out.ID, "")
		if err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos recuperar los productos actualizados.")
		}
		for _, item := range out.Items {
			if qty, parseErr := strconv.ParseFloat(item.Qty, 64); parseErr == nil {
				out.ItemCount += int(qty)
			}
		}
		_ = a.paymentSummary(ctx, s, &out)
		return TableSubmission{Order: out}, nil
	}
	if !errors.Is(err, ErrNotFound) {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos validar las comandas abiertas de la mesa.")
	}

	prepared, subtotal, preparationErr := a.prepareItems(tx.Context(), s, "", in.Items)
	if preparationErr != nil {
		return result, preparationErr
	}

	// El comensal queda prerregistrado por su número y la comanda de la mesa enlazada a él.
	customerID, err := a.repo.RegisterConciergeCustomer(tx.Context(), s, in.CustomerPhone, in.CustomerName)
	if err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos registrar al cliente del pedido.")
	}
	var out domain.Order
	out, err = a.repo.CreateQROrder(tx.Context(), s, tableID, in, subtotal, customerID)
	if err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos guardar el pedido.")
	}
	if a.reservations != nil {
		if err := a.reservations.ClaimTable(tx.Context(), s, tableID, out.ID); err != nil {
			return result, err
		}
	}
	roundID, _, roundErr := a.repo.CreateKitchenRound(tx.Context(), s, out.ID, "confirmado", "concierge")
	if roundErr != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos abrir la primera ronda de cocina.")
	}
	if err = a.repo.InsertItems(tx.Context(), s, out.ID, roundID, prepared); err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos guardar los productos.")
	}
	if quantityErr := a.stock.ApplyOrderQuantityDelta(tx.Context(), s, out.ID, domain.PreparedQuantityUsage(prepared), "sale"); quantityErr != nil {
		return result, quantityErr
	}
	recipeUsage, recipeErr := a.stock.DesiredRecipeUsage(tx.Context(), s, domain.PreparedRecipeProductUsage(prepared))
	if recipeErr != nil {
		return result, orderFailure(apperror.Unavailable, "recipe_inventory_unavailable", "No pudimos validar el consumo de recetas.")
	}
	if quantityErr := a.stock.ApplyRecipeUsageDelta(tx.Context(), s, out.ID, recipeUsage); quantityErr != nil {
		return result, quantityErr
	}
	if costErr := a.stock.CaptureOrderCosts(tx.Context(), s, out.ID); costErr != nil {
		return result, costErr
	}
	if _, err = a.repo.SaveQRCreateRequest(tx.Context(), s, tableID, in, out, roundID); err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos registrar la idempotencia del pedido.")
	}
	if _, err = a.repo.AuditQRCreated(tx.Context(), s, tableID, in, out); err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos registrar la trazabilidad del pedido.")
	}
	if err = a.runBeforeCommit(tx.Context(), s, in.BeforeCommit, out.ID, &out); err != nil {
		return result, err
	}
	if err = tx.Commit(ctx); err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos confirmar el pedido.")
	}

	out.Items, _ = a.repo.Items(ctx, s, out.ID, "")
	for _, item := range out.Items {
		if qty, parseErr := strconv.ParseFloat(item.Qty, 64); parseErr == nil {
			out.ItemCount += int(qty)
		}
	}
	_ = a.paymentSummary(ctx, s, &out)
	return TableSubmission{Order: out, Created: true}, nil

}

func (a *Orders) TableBill(ctx context.Context, s scope, tableID string) (domain.Order, error) {
	o, err := a.repo.OpenTableOrder(ctx, s, tableID)
	if errors.Is(err, ErrNotFound) {
		return o, orderFailure(apperror.NotFound, "open_order_not_found", "La mesa no tiene una cuenta abierta.")
	}
	if err != nil {
		return o, orderFailure(apperror.Unavailable, "bill_unavailable", "No pudimos cargar la cuenta de la mesa.")
	}
	available, err := a.canRequestTableBill(ctx, s, o)
	if err != nil {
		return o, err
	}
	if !available {
		return o, orderFailure(apperror.Conflict, "products_not_delivered", "Podrás pedir la cuenta cuando el mozo haya entregado todos los productos de tu pedido.")
	}
	o.Items, err = a.repo.Items(ctx, s, o.ID, "")
	if err != nil {
		return o, orderFailure(apperror.Unavailable, "bill_unavailable", "No pudimos cargar el detalle de la cuenta.")
	}
	if err = a.paymentSummary(ctx, s, &o); err != nil {
		return o, orderFailure(apperror.Unavailable, "bill_unavailable", "No pudimos calcular el saldo pendiente.")
	}
	return o, nil
}

// El estado agregado incluye todas las rondas; los platos se verifican también
// para no habilitar la cuenta si queda alguna entrega pendiente.
func (a *Orders) canRequestTableBill(ctx context.Context, s scope, o domain.Order) (bool, error) {
	if o.TableID == "" || o.CompletedAt != "" || o.Status != "entregado" {
		return false, nil
	}
	pending, err := a.repo.UndeliveredItems(ctx, s, o.ID)
	if err != nil {
		return false, orderFailure(apperror.Unavailable, "bill_unavailable", "No pudimos verificar la entrega de tu pedido.")
	}
	return !pending, nil
}
