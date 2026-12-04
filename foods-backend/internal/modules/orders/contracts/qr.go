// Package contracts exposes stable integration DTOs for the Orders bounded context.
// Consumers do not depend on Orders use-case implementations.
package contracts

import (
	"context"

	"github.com/foods-platform/foods-backend/internal/modules/orders/domain"
)

// BeforeCommit lets the caller write its own durable records (for example the
// staff notice of a Concierge order) in the Orders transaction. It runs only
// when a new order or round was persisted, never on an idempotent replay; ctx
// carries the transaction and an error rolls the whole order back. Order holds
// the persisted order (for an added round, its id, code, customer and total).
type BeforeCommit func(ctx context.Context, order Order) error

type QROrderInput struct {
	CustomerName   string                  `json:"customerName"`
	CustomerPhone  string                  `json:"customerPhone"`
	ConversationID string                  `json:"conversationId"`
	RequestID      string                  `json:"requestId"`
	Notes          string                  `json:"notes"`
	Items          []domain.OrderItemInput `json:"items"`
	// BeforeCommit is not part of the payload nor of its idempotency hash.
	BeforeCommit BeforeCommit `json:"-"`
}

type TableSubmission struct {
	Order   domain.Order
	Created bool
}

// Read-side projections published by Orders. Aliases keep existing JSON and
// transaction contracts stable while consumers stop importing domain directly.
type Order = domain.Order
type OrderItem = domain.OrderItem
type OrderItemInput = domain.OrderItemInput

var Channels = domain.Channels
var ServiceChannels = domain.ServiceChannels

// NormalizeChannel publica la compatibilidad de lectura de tipos históricos.
func NormalizeChannel(channel string) string { return domain.NormalizeChannel(channel) }

// ConciergeDeliveryInput crea un pedido de delivery o recojo sin mesa.
// Concierge calcula DeliveryFee y DistanceKm con las tarifas del local antes
// de enviarlo; Orders no recibe precios de productos desde el cliente.
type ConciergeDeliveryInput struct {
	RequestFingerprint string                  `json:"-"`
	OrderID            string                  `json:"orderId,omitempty"`
	ExpectedOrderTotal string                  `json:"expectedOrderTotal,omitempty"`
	Channel            string                  `json:"channel"`
	CustomerName       string                  `json:"customerName"`
	CustomerPhone      string                  `json:"customerPhone"`
	ConversationID     string                  `json:"conversationId"`
	RequestID          string                  `json:"requestId"`
	Address            string                  `json:"address"`
	Reference          string                  `json:"reference"`
	Notes              string                  `json:"notes"`
	Latitude           *float64                `json:"latitude"`
	Longitude          *float64                `json:"longitude"`
	DistanceKm         *float64                `json:"distanceKm"`
	DeliveryFee        float64                 `json:"deliveryFee"`
	Items              []domain.OrderItemInput `json:"items"`
	// CounterTableID es el mostrador del QR que originó una venta por mostrador; solo se audita.
	CounterTableID string `json:"-"`
	// BeforeCommit is not part of the payload nor of its idempotency hash.
	BeforeCommit BeforeCommit `json:"-"`
}

// ConciergeOrderState indica si el pedido de una conversación sigue en
// atención (mesa abierta o delivery/recojo no entregado ni cancelado).
type ConciergeOrderState struct {
	Order          domain.Order
	Active         bool
	CanRequestBill bool
}

// Origin publica el origen del pedido ("counter" para la venta por mostrador).
func Origin(channel string) string { return domain.Origin(channel) }

// StaleTableAccountCode es el conflicto de una mesa cuya cuenta anterior sigue
// abierta sin rondas nuevas: un QR nuevo no le suma pedidos hasta que el personal
// la atienda.
const StaleTableAccountCode = "table_account_stale"

// StaleTableAccount describe la comanda abierta de una mesa y si se considera
// una cuenta anterior sin cerrar.
type StaleTableAccount struct {
	OrderID      string
	LastActivity string
	Stale        bool
}
