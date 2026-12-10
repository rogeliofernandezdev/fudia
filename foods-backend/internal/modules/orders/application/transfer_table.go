package application

import (
	"context"
	"errors"
	"strings"

	"github.com/foods-platform/foods-backend/internal/modules/orders/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/idempotency"
)

type TransferTableInput struct {
	TableID string `json:"tableId"`
}

// TransferTable mueve una cuenta abierta de mesa (Salón o QR en mesa) hacia otra
// mesa libre antes de cerrar la cuenta. Una vez cerrada la cuenta (bill_closed_at)
// solo resta cobrar y ya no se permite cambiar de mesa.
func (a *Orders) TransferTable(ctx context.Context, s scope, id string, in TransferTableInput) (domain.Order, error) {
	var result domain.Order
	in.TableID = strings.TrimSpace(in.TableID)
	if in.TableID == "" {
		return result, orderFailure(apperror.Invalid, "invalid_table", "Selecciona la mesa destino.")
	}
	tx, err := idempotency.Begin[domain.Order](ctx, a.work, s, "orders.table.transfer:"+id, in)
	if err != nil {
		return result, err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return tx.Result, nil
	}

	// Leemos la mesa actual sin bloquear para adquirir ambos bloqueos de `tables`
	// en orden determinístico antes de bloquear `orders`, evitando deadlocks con QR.
	currentTableID, err := a.repo.OrderTableID(tx.Context(), s, id)
	if errors.Is(err, ErrNotFound) {
		return result, orderFailure(apperror.NotFound, "order_not_found", "El pedido no existe en este local.")
	}
	if err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos consultar la atención.")
	}
	if currentTableID != "" && currentTableID == in.TableID {
		return result, orderFailure(apperror.Invalid, "same_table", "El pedido ya está en esa mesa.")
	}

	var fromName, toName, toServiceType string
	if currentTableID != "" {
		fromName, toName, toServiceType, err = a.repo.LockTransferTables(tx.Context(), s, currentTableID, in.TableID)
		if errors.Is(err, ErrNotFound) {
			return result, orderFailure(apperror.NotFound, "table_not_found", "La mesa destino no existe o está inactiva en este local.")
		}
		if err != nil {
			return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos bloquear las mesas para realizar el cambio.")
		}
	}

	o, err := a.lockService(tx.Context(), s, id)
	if err != nil {
		return result, err
	}
	if !domain.TableAccount(o.Channel, o.TableID) || o.TableID == "" {
		return result, orderFailure(apperror.Conflict, "table_account_required", "Solo las cuentas abiertas en mesa pueden cambiar de mesa.")
	}
	if o.BillClosedAt != "" {
		return result, orderFailure(apperror.Conflict, "bill_already_closed", "La cuenta ya está cerrada. No se puede cambiar de mesa porque solo queda cobrar.")
	}
	if o.TableID == in.TableID {
		return result, orderFailure(apperror.Invalid, "same_table", "El pedido ya está en esa mesa.")
	}
	if o.TableID != currentTableID {
		return result, orderFailure(apperror.Conflict, "table_changed", "La mesa del pedido cambió hace un momento. Actualiza e inténtalo de nuevo.")
	}
	if toServiceType != "table" {
		return result, orderFailure(apperror.Conflict, "counter_not_table", "No puedes mover una mesa hacia un mostrador.")
	}

	occupied, err := a.repo.TableOccupiedByOther(tx.Context(), s, in.TableID, o.ID)
	if err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos verificar la disponibilidad de la mesa destino.")
	}
	if occupied {
		return result, orderFailure(apperror.Conflict, "table_occupied", "La mesa destino ya tiene un pedido abierto.")
	}

	if a.reservations != nil {
		if err := a.reservations.TransferTable(tx.Context(), s, o.TableID, in.TableID, o.ID); err != nil {
			return result, err
		}
	}

	if err := a.repo.TransferOrderTable(tx.Context(), s, o.ID, o.TableID, in.TableID, fromName, toName); err != nil {
		return result, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos completar el cambio de mesa.")
	}

	if result, err = a.Get(tx.Context(), s, o.ID); err != nil {
		return domain.Order{}, err
	}
	if err = tx.CommitResult(ctx, result); err != nil {
		return domain.Order{}, orderFailure(apperror.Unavailable, "order_unavailable", "No pudimos completar el cambio de mesa.")
	}
	return result, nil
}
