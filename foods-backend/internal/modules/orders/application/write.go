package application

import (
	"context"
	"errors"
	deliverycontracts "github.com/foods-platform/foods-backend/internal/modules/delivery/contracts"
	"github.com/foods-platform/foods-backend/internal/modules/orders/contracts"
	"github.com/foods-platform/foods-backend/internal/modules/orders/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/idempotency"
	"strings"
)

func (a *Orders) Create(ctx context.Context, s scope, in domain.OrderInput) (domain.Order, error) {
	return a.create(ctx, s, in, nil)
}

type externalOrderRepository interface {
	CreatePricedOrder(context.Context, scope, domain.OrderInput, int64) (domain.Order, error)
}

func (a *Orders) CreateExternalPickup(ctx context.Context, s scope, in contracts.ExternalPickup) (domain.Order, error) {
	if len(in.Lines) == 0 || len(in.Lines) > 50 || in.Reference == "" || in.BeforeCommit == nil {
		return domain.Order{}, orderFailure(apperror.Invalid, "invalid_external_order", "El pedido externo no es válido.")
	}
	order := domain.OrderInput{Channel: "delivery", CustomerName: in.CustomerName, Notes: in.Notes, SendToKitchen: true}
	for _, line := range in.Lines {
		if line.Quantity < 1 || line.Quantity > 99 || line.UnitMinor < 0 || line.UnitMinor > 99999999999 {
			return domain.Order{}, orderFailure(apperror.Invalid, "invalid_external_order", "Revisa la cantidad y el precio del pedido.")
		}
		order.Items = append(order.Items, domain.OrderItemInput{ProductID: line.ProductID, Qty: float64(line.Quantity), Note: line.Note})
	}
	return a.create(ctx, s, order, &in)
}

func (a *Orders) create(ctx context.Context, s scope, in domain.OrderInput, external *contracts.ExternalPickup) (domain.Order, error) {
	var result domain.Order
	// `mostrador` registra una venta por mostrador (sin mesa); se conserva para
	// distinguir su origen y se lee como Recojo en local.
	in.Channel = strings.TrimSpace(in.Channel)
	in.CustomerName = strings.TrimSpace(in.CustomerName)
	in.TableID = strings.TrimSpace(in.TableID)
	if !domain.ValidOrderChannel(in.Channel) || len(in.Items) == 0 || in.DeliveryFee < 0 {
		return result, orderFailure(apperror.Invalid, "invalid_order", "El canal y al menos un producto son obligatorios.")
	}
	if in.Channel == domain.ChannelCounter {
		in.Address, in.Reference, in.DeliveryFee = "", "", 0
	}
	if external == nil {
		if message := deliverycontracts.ValidateContact(in.Channel, in.CustomerName, in.CustomerPhone, in.Address, in.Reference); message != "" {
			return result, orderFailure(apperror.Invalid, "invalid_order", message)
		}
	}
	if code, message := domain.TableRequirement(in.Channel, in.TableID, ""); code != "" {
		return result, orderFailure(apperror.Invalid, code, message)
	}
	operation, payload := "orders.create", any(in)
	if external != nil {
		operation, payload = "orders.create.external_pickup", external
	}
	tx, err := idempotency.Begin[domain.Order](ctx, a.work, s, operation, payload)
	if err != nil {
		return result, err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return tx.Result, nil
	}
	// Con la transacción abierta, toda lectura usa su conexión: el contexto
	// externo tomaría otra del pool y, con el pool lleno, ambas esperarían.
	if pointErr := a.resolveDeliveryPoint(tx.Context(), s, &in); pointErr != nil {
		return result, pointErr
	}

	var customerID, tableID *string
	if in.CustomerID != "" {
		var ok bool
		if err = func() error { var err error; ok, err = a.repo.CustomerActive(tx.Context(), s, in); return err }(); err != nil || !ok {
			return result, orderFailure(apperror.Invalid, "invalid_order", "El cliente no existe.")
		}
		customerID = &in.CustomerID
	}
	if in.TableID != "" {
		var tableServiceType string
		if err = func() error { var err error; tableServiceType, err = a.repo.LockTable(tx.Context(), s, in); return err }(); errors.Is(err, ErrNotFound) {
			return result, orderFailure(apperror.Invalid, "invalid_order", "La mesa no existe.")
		} else if err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos bloquear la mesa para abrir la comanda.")
		}
		// Un mostrador nunca abre una cuenta de mesa: se valida bajo el bloqueo.
		if code, message := domain.TableRequirement(in.Channel, in.TableID, tableServiceType); code != "" {
			return result, orderFailure(apperror.Conflict, code, message)
		}
		var occupied bool
		if err = func() error { var err error; occupied, err = a.repo.TableOccupied(tx.Context(), s, in); return err }(); err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos guardar el pedido.")
		}
		if occupied {
			return result, orderFailure(apperror.Conflict, "table_occupied", "La mesa ya tiene un pedido abierto.")
		}
		tableID = &in.TableID
	}

	prepared, subtotal, preparationErr := a.prepareItems(tx.Context(), s, "", in.Items)
	if preparationErr != nil {
		return result, preparationErr
	}
	total := subtotal + in.DeliveryFee
	initialStatus := "nuevo"
	if in.SendToKitchen {
		initialStatus = "confirmado"
	}

	var o domain.Order
	if external == nil {
		o, err = a.repo.CreateOrder(tx.Context(), s, in, customerID, tableID, subtotal, total, initialStatus)
	} else {
		priced, ok := a.repo.(externalOrderRepository)
		if !ok {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos crear el pedido externo.")
		}
		var totalMinor int64
		for i, line := range external.Lines {
			if prepared[i].ItemType == "combo" || len(prepared[i].Modifiers) > 0 || len(prepared[i].Selections) > 0 {
				return result, orderFailure(apperror.Conflict, "external_order_options_unsupported", "Revisa los platos con variantes u opciones.")
			}
			minor := line.UnitMinor
			prepared[i].ExactUnitMinor = &minor
			totalMinor += int64(line.Quantity) * minor
		}
		if totalMinor > 999999999999 {
			return result, orderFailure(apperror.Invalid, "invalid_external_order", "El total supera el importe permitido.")
		}
		o, err = priced.CreatePricedOrder(tx.Context(), s, in, totalMinor)
	}
	if err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos guardar el pedido.")
	}
	if tableID != nil && a.reservations != nil {
		if err := a.reservations.ClaimTable(tx.Context(), s, *tableID, o.ID); err != nil {
			return result, err
		}
	}
	if err = a.repo.InsertItems(tx.Context(), s, o.ID, "", prepared); err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos guardar los productos del pedido.")
	}
	if quantityErr := a.stock.ApplyOrderQuantityDelta(tx.Context(), s, o.ID, domain.PreparedQuantityUsage(prepared), "sale"); quantityErr != nil {
		return result, quantityErr
	}
	recipeUsage, recipeErr := a.stock.DesiredRecipeUsage(tx.Context(), s, domain.PreparedRecipeProductUsage(prepared))
	if recipeErr != nil {
		return result, orderFailure(apperror.Unavailable, "recipe_inventory_unavailable", "No pudimos validar el consumo de recetas.")
	}
	if quantityErr := a.stock.ApplyRecipeUsageDelta(tx.Context(), s, o.ID, recipeUsage); quantityErr != nil {
		return result, quantityErr
	}
	if costErr := a.stock.CaptureOrderCosts(tx.Context(), s, o.ID); costErr != nil {
		return result, costErr
	}
	if in.SendToKitchen {
		if err = a.repo.SyncServiceStatus(tx.Context(), s, o.ID); err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos actualizar la preparación.")
		}
		o, err = a.repo.Record(tx.Context(), s, o.ID)
		if err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos leer el pedido.")
		}
	}
	if err = a.paymentSummary(tx.Context(), s, &o); err != nil {
		return result, err
	}
	if external != nil {
		if err = external.BeforeCommit(tx.Context(), o); err != nil {
			return result, err
		}
	}
	if err = tx.CommitResult(ctx, o); err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos guardar el pedido.")
	}
	_ = a.audit.Record(ctx, s, "created", "order", o.ID)
	if in.SendToKitchen {
		_ = a.audit.Record(ctx, s, "kitchen.submitted", "order", o.ID)
		if external == nil {
			a.dispatchChanged(ctx, s, o.ID)
		}
	}
	return o, nil

}

// resolveDeliveryPoint valida el punto del mapa y calcula la distancia desde el
// local. Fuera de delivery el punto se descarta; sin coordenadas del local se
// guarda el punto sin distancia.
func (a *Orders) resolveDeliveryPoint(ctx context.Context, s scope, in *domain.OrderInput) error {
	in.DeliveryDistanceKm = nil
	if in.Channel != "delivery" {
		in.DeliveryLatitude, in.DeliveryLongitude = nil, nil
		return nil
	}
	if in.DeliveryLatitude == nil && in.DeliveryLongitude == nil {
		return nil
	}
	if in.DeliveryLatitude == nil || in.DeliveryLongitude == nil || !deliverycontracts.ValidCoordinates(*in.DeliveryLatitude, *in.DeliveryLongitude) {
		return orderFailure(apperror.Invalid, "invalid_delivery_point", "Marca un punto de entrega válido en el mapa.")
	}
	latitude, longitude, err := a.repo.LocationPoint(ctx, s)
	if err != nil {
		return orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos guardar el pedido.")
	}
	if latitude != nil && longitude != nil {
		distance := deliverycontracts.DistanceKm(*latitude, *longitude, *in.DeliveryLatitude, *in.DeliveryLongitude)
		in.DeliveryDistanceKm = &distance
	}
	return nil
}

func (a *Orders) Update(ctx context.Context, s scope, id string, in domain.OrderUpdateInput) (domain.Order, error) {
	var result domain.Order
	in.CustomerName = strings.TrimSpace(in.CustomerName)
	if len(in.Items) == 0 || in.DeliveryFee < 0 {
		return result, orderFailure(apperror.Invalid, "invalid_order", "La comanda necesita al menos un producto y montos válidos.")
	}

	tx, err := idempotency.Begin[domain.Order](ctx, a.work, s, "orders.update:"+id, in)
	if err != nil {
		return result, err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return tx.Result, nil
	}

	var currentStatus, channel, waiterID string
	err = func() error {
		var err error
		currentStatus, channel, waiterID, err = a.repo.LockEditableOrder(tx.Context(), s, id)
		return err
	}()
	if errors.Is(err, ErrNotFound) {
		return result, orderFailure(apperror.NotFound, "order_not_found", "El pedido no existe.")
	}
	if err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos actualizar el pedido.")
	}
	if !domain.CanManageOrderService(s.UserID, channel, waiterID) {
		return result, orderFailure(apperror.Forbidden, "order_assigned_to_another_waiter", "Esta mesa está siendo atendida por otro mozo. Solo puedes consultar su detalle.")
	}
	if in.ExpectedVersion != "" {
		current, readErr := a.repo.Record(tx.Context(), s, id)
		if readErr != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos validar la versión de la comanda.")
		}
		if current.Version != in.ExpectedVersion {
			return result, orderFailure(apperror.Conflict, "order_changed", "El pedido cambió en otro dispositivo. Conserva tus cambios y revisa la comanda actual antes de volver a guardarla.")
		}
	}
	if !domain.EditableOrderStatus(currentStatus) {
		return result, orderFailure(apperror.Conflict, "order_not_editable", "Solo se puede editar un pedido en estado Nuevo o Confirmado.")
	}
	if channel == "salon" && currentStatus != "nuevo" {
		var sent bool
		if err = func() error { var err error; sent, err = a.repo.HasServiceItems(tx.Context(), s, id); return err }(); err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos validar la comanda.")
		}
		if sent {
			return result, orderFailure(apperror.Conflict, "sent_order_not_editable", "Agrega productos a la cuenta sin reemplazar la comanda enviada.")
		}
	}
	var hasKitchenRounds bool
	if err = func() error {
		var err error
		hasKitchenRounds, err = a.repo.HasKitchenRounds(tx.Context(), s, id)
		return err
	}(); err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos validar las rondas de cocina.")
	}
	if hasKitchenRounds {
		return result, orderFailure(apperror.Conflict, "round_order_not_editable", "Esta comanda ya tiene rondas enviadas a cocina. Agrega una nueva ronda en lugar de reemplazar sus productos.")
	}
	paid, paidErr := a.repo.NetPaid(tx.Context(), s, id)
	if paidErr != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos validar los pagos del pedido.")
	}
	if paid > 0.00001 {
		return result, orderFailure(apperror.Conflict, "paid_order_not_editable", "No se puede modificar una comanda después de registrar pagos. Devuelve los pagos antes de editarla.")
	}
	if channel == "delivery" && strings.TrimSpace(in.Address) == "" {
		return result, orderFailure(apperror.Invalid, "invalid_order", "El pedido de delivery necesita una dirección.")
	}

	previousUsage, err := a.repo.QuantityUsage(tx.Context(), s, id)
	if err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos cargar las cantidades actuales del pedido.")
	}
	previousRecipeUsage, err := a.stock.NetRecipeUsage(tx.Context(), s, id)
	if err != nil {
		return result, orderFailure(apperror.Unavailable, "recipe_inventory_unavailable", "No pudimos cargar el consumo actual de recetas.")
	}
	prepared, subtotal, preparationErr := a.prepareItems(tx.Context(), s, id, in.Items)
	if preparationErr != nil {
		return result, preparationErr
	}
	nextUsage := domain.PreparedQuantityUsage(prepared)
	costProducts := make(map[string]float64, len(previousUsage)+len(nextUsage))
	for productID := range previousUsage {
		costProducts[productID] = 0
	}
	for productID := range nextUsage {
		costProducts[productID] = 0
	}
	if err := a.stock.LockOrderCostProducts(tx.Context(), s, costProducts); err != nil {
		return result, err
	}
	if quantityErr := a.stock.ApplyOrderQuantityDelta(tx.Context(), s, id, domain.QuantityUsageDelta(previousUsage, nextUsage), "sale_adjustment"); quantityErr != nil {
		return result, quantityErr
	}
	nextRecipeUsage, recipeErr := a.stock.DesiredRecipeUsage(tx.Context(), s, domain.PreparedRecipeProductUsage(prepared))
	if recipeErr != nil {
		return result, orderFailure(apperror.Unavailable, "recipe_inventory_unavailable", "No pudimos validar el consumo de recetas.")
	}
	if quantityErr := a.stock.ApplyRecipeUsageDelta(tx.Context(), s, id, domain.QuantityUsageDelta(previousRecipeUsage, nextRecipeUsage)); quantityErr != nil {
		return result, quantityErr
	}
	total := subtotal + in.DeliveryFee

	_, err = a.repo.UpdateOrder(tx.Context(), s, id, in, subtotal, total)
	if err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos actualizar el pedido.")
	}
	if _, err = a.repo.DeleteItems(tx.Context(), s, id); err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos actualizar los productos del pedido.")
	}
	if err = a.repo.InsertItems(tx.Context(), s, id, "", prepared); err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos actualizar los productos del pedido.")
	}
	if costErr := a.stock.CaptureOrderCosts(tx.Context(), s, id); costErr != nil {
		return result, costErr
	}

	o, err := a.Get(tx.Context(), s, id)
	if err != nil {
		return result, err
	}
	if err = tx.CommitResult(ctx, o); err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos actualizar el pedido.")
	}
	_ = a.audit.Record(ctx, s, "updated", "order", o.ID)
	return o, nil

}
func (a *Orders) SetStatus(ctx context.Context, s scope, id string, in OrderStatusInput) (domain.Order, error) {
	return a.setStatus(ctx, s, id, in, nil)
}
func (a *Orders) CancelExternalPickup(ctx context.Context, s scope, id string, hook contracts.BeforeCommit) (domain.Order, error) {
	if hook == nil {
		return domain.Order{}, orderFailure(apperror.Invalid, "invalid_external_order", "El pedido externo requiere una confirmación transaccional.")
	}
	return a.setStatus(ctx, s, id, OrderStatusInput{Status: "cancelado"}, hook)
}
func (a *Orders) setStatus(ctx context.Context, s scope, id string, in OrderStatusInput, externalHook contracts.BeforeCommit) (domain.Order, error) {
	var result domain.Order
	if !domain.ValidOrderStatus(in.Status) {
		return result, orderFailure(apperror.Invalid, "invalid_status", "El estado no es válido.")
	}
	// Cancelar revierte stock: la clave del intento evita una segunda reversa.
	tx, err := idempotency.Begin[domain.Order](ctx, a.work, s, "orders.status:"+id, in)
	if err != nil {
		return result, err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return tx.Result, nil
	}

	var current, channel, tableID, waiterID string
	var completed bool
	var total float64
	err = func() error {
		var err error
		current, channel, tableID, total, completed, waiterID, err = a.repo.LockOrderStatus(tx.Context(), s, id)
		return err
	}()
	if errors.Is(err, ErrNotFound) {
		return result, orderFailure(apperror.NotFound, "order_not_found", "El pedido no existe.")
	}
	if err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos actualizar el pedido.")
	}
	if externalHook != nil {
		if channel != "delivery" && channel != "recojo" {
			return result, orderFailure(apperror.Conflict, "external_order_channel_invalid", "El pedido no corresponde a un delivery externo.")
		}
		if current == "cancelado" {
			out, err := a.Get(tx.Context(), s, id)
			if err != nil {
				return result, err
			}
			if err = externalHook(tx.Context(), out); err != nil {
				return result, err
			}
			if err = tx.CommitResult(ctx, out); err != nil {
				return result, err
			}
			return out, nil
		}
	}
	if !domain.CanManageOrderService(s.UserID, channel, waiterID) {
		return result, orderFailure(apperror.Forbidden, "order_assigned_to_another_waiter", "Esta mesa está siendo atendida por otro mozo. Solo puedes consultar su detalle.")
	}
	if (current == "confirmado" && in.Status == "preparando") || (current == "preparando" && in.Status == "listo") {
		return result, orderFailure(apperror.Conflict, "kitchen_transition_required", "Los estados de preparación solo se actualizan desde Cocina.")
	}
	if channel == "delivery" && (in.Status == "en_camino" || in.Status == "entregado") {
		// Delivery Fudia: el repartidor marca recojo y entrega desde su enlace (lo que
		// ve el cliente en el chat); caja solo cobra (2026-11-14).
		active, err := a.repo.PartnerDeliveryActive(tx.Context(), s, id)
		if err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos validar el reparto del pedido.")
		}
		if active {
			return result, orderFailure(apperror.Conflict, "delivery_handled_by_partner", "El repartidor de Delivery Fudia marca el recojo y la entrega. En caja solo se cobra.")
		}
	}
	var hasService bool
	if in.Status == "cancelado" && channel == "delivery" && (current == "listo" || current == "en_camino" || current == "entregado") {
		// Delivery Fudia: preparado y en manos de una central, nadie puede cancelarlo.
		assigned, err := a.repo.PartnerDeliveryAssigned(tx.Context(), s, id)
		if err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos validar el reparto del pedido.")
		}
		if assigned {
			return result, orderFailure(apperror.Conflict, "delivery_in_progress_not_cancellable", "El pedido ya está preparado y en proceso de entrega. No se puede cancelar.")
		}
	}
	if in.Status == "cancelado" {
		var started bool
		if err = func() error {
			var err error
			hasService, started, err = a.repo.ServiceStarted(tx.Context(), s, id)
			return err
		}(); err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos validar los productos.")
		}
		if started || (!hasService && (current == "preparando" || current == "listo" || current == "en_camino")) {
			return result, orderFailure(apperror.Conflict, "cancellation_requires_void", "Ya hay productos preparados o entregados. Esta cuenta requiere un flujo de anulación.")
		}
	}
	releasingTable := current == "entregado" && in.Status == "entregado" && domain.TableAccount(channel, tableID) && tableID != "" && !completed
	allowed := releasingTable
	for _, next := range domain.Transitions[current] {
		if next == in.Status {
			allowed = true
			break
		}
	}
	if in.Status == "cancelado" {
		if hasService {
			// Direct delivery is ready immediately, not prepared. Its unserved
			// quantities can still be reversed if no station has started work.
			allowed = current == "nuevo" || current == "confirmado" || current == "preparando" || current == "listo"
		}
		allowed = allowed && !completed
	}
	if !allowed {
		return result, orderFailure(apperror.Conflict, "invalid_transition", "No se puede pasar de "+current+" a "+in.Status+".")
	}

	paid, paidErr := a.repo.NetPaid(tx.Context(), s, id)
	if paidErr != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos validar el estado de cobro del pedido.")
	}
	if in.Status == "entregado" && releasingTable && paid+0.00001 < total {
		return result, orderFailure(apperror.Conflict, "payment_required_before_delivery", "La mesa no puede liberarse mientras exista saldo pendiente.")
	}
	// Fuera del salón primero se cobra y luego se entrega (2026-11-14). La
	// confirmación de la central de Delivery Fudia no pasa por aquí.
	// Los pedidos QR con mesa siguen la cuenta de mesa (2026-12-02).
	if in.Status == "entregado" && !domain.TableAccount(channel, tableID) && paid+0.00001 < total {
		return result, orderFailure(apperror.Conflict, "payment_required_before_delivery", "Cobra el pedido antes de entregarlo.")
	}
	// Todo delivery se cobra en caja antes de salir (2026-11-25): «En camino» exige saldo cero.
	if in.Status == "en_camino" && paid+0.00001 < total {
		return result, orderFailure(apperror.Conflict, "payment_required_before_dispatch", "Falta cobrar en caja: el pedido sale cuando su saldo está en cero.")
	}
	if in.Status == "cancelado" && paid > 0.00001 {
		return result, orderFailure(apperror.Conflict, "refund_required_before_cancel", "Devuelve primero los pagos registrados antes de cancelar el pedido.")
	}

	if in.Status == "cancelado" {
		usage, usageErr := a.repo.QuantityUsage(tx.Context(), s, id)
		if usageErr != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos cargar las cantidades del pedido.")
		}
		if quantityErr := a.stock.ApplyOrderQuantityDelta(tx.Context(), s, id, domain.QuantityUsageDelta(usage, map[string]float64{}), "sale_reversal"); quantityErr != nil {
			return result, quantityErr
		}
		recipeUsage, recipeErr := a.stock.NetRecipeUsage(tx.Context(), s, id)
		if recipeErr != nil {
			return result, orderFailure(apperror.Unavailable, "recipe_inventory_unavailable", "No pudimos cargar el consumo de recetas del pedido.")
		}
		if quantityErr := a.stock.ApplyRecipeUsageDelta(tx.Context(), s, id, domain.QuantityUsageDelta(recipeUsage, map[string]float64{})); quantityErr != nil {
			return result, quantityErr
		}
	}

	if in.Status == "confirmado" {
		if _, err = a.repo.SubmitServiceItems(tx.Context(), s, id); err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos enviar los productos.")
		}
	}
	if in.Status == "entregado" {
		var pending bool
		if err = func() error {
			var err error
			pending, err = a.repo.PendingServiceItems(tx.Context(), s, id)
			return err
		}(); err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos validar la entrega.")
		}
		if pending {
			return result, orderFailure(apperror.Conflict, "items_not_ready", "Todavía hay productos en preparación.")
		}
		if _, err = a.repo.DeliverServiceItems(tx.Context(), s, id); err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos registrar la entrega.")
		}
	}
	tag, err := a.repo.SetStatus(tx.Context(), s, id, in)
	if err != nil || tag == 0 {
		return result, orderFailure(apperror.NotFound, "order_not_found", "El pedido no existe.")
	}
	if in.Status == "confirmado" {
		if err = a.repo.SyncServiceStatus(tx.Context(), s, id); err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos actualizar la atención.")
		}
		if domain.TableAccount(channel, tableID) {
			if err = a.repo.AssignAttendant(tx.Context(), s, id, s.UserID); err != nil {
				return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos registrar quién atiende.")
			}
		}
	}
	if _, err = a.CompleteDeliveredAccount(tx.Context(), s, id); err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos finalizar la cuenta del pedido.")
	}
	o, err := a.Get(tx.Context(), s, id)
	if err != nil {
		return result, err
	}
	if in.Status == "en_camino" {
		if err = a.noticeOnTheWay(tx.Context(), s, o); err != nil {
			return result, err
		}
	}
	if in.Status == "cancelado" {
		if err = a.noticeCancelled(tx.Context(), s, id); err != nil {
			return result, err
		}
	}
	if externalHook != nil {
		if err = externalHook(tx.Context(), o); err != nil {
			return result, err
		}
	}
	if err = tx.CommitResult(ctx, o); err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos actualizar el pedido.")
	}
	action := "status_updated"
	if in.Status == "entregado" {
		action = "order.delivered"
		if o.CompletedAt != "" {
			action = "order.completed"
		}
	}
	_ = a.audit.Record(ctx, s, action, "order", id)
	a.dispatchChanged(ctx, s, id)
	return o, nil

}

type OrderStatusInput struct {
	Status string `json:"status"`
}
type OrderStock interface {
	LockOrderCostProducts(context.Context, scope, map[string]float64) error
	CaptureOrderCosts(context.Context, scope, string) error
	ApplyOrderQuantityDelta(context.Context, scope, string, map[string]float64, string) error
	DesiredRecipeUsage(context.Context, scope, map[string]float64) (map[string]float64, error)
	NetRecipeUsage(context.Context, scope, string) (map[string]float64, error)
	ApplyRecipeUsageDelta(context.Context, scope, string, map[string]float64) error
}
