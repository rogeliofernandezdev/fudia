// Package contracts exposes Inventory's integration payloads without leaking its application layer.
package contracts

import (
	"errors"
	"github.com/foods-platform/foods-backend/internal/modules/inventory/domain"
)

type Balance = domain.InventoryBalanceLock

type Movement struct {
	ProductID                                          *string
	ItemID, Type, SourceType, SourceID, Note           string
	Delta, Balance, UnitCost, ValueDelta, BalanceValue float64
	// SourceLine identifica la línea del evento de origen dentro del documento
	// (stock_movements_source_event_idx). Vacía en documentos de una línea.
	SourceLine string
}

type PurchaseReceipt struct {
	ItemID string
	ProductID *string
	Quantity, UnitsPerPresentation, UnitCost float64
	ReceiptID, Note string
	// LineID es la línea de la orden de compra recibida: identifica el evento
	// para que aplicar dos veces la misma línea de una recepción deje un solo
	// movimiento.
	LineID string
}

// PurchaseReturn reverses part of a receipt. UnitCost is the receipt's cost per
// presentation: the outflow is valued at that cost and the average is recalculated.
type PurchaseReturn struct {
	// LineID es la línea de la recepción devuelta.
	ItemID, Kind, ReturnID, Note, LineID string
	Quantity, UnitsPerPresentation, UnitCost float64
}

// ErrInsufficientStock is a stable business result of Inventory, not a SQL error.
var ErrInsufficientStock = errors.New("insufficient stock for purchase return")
