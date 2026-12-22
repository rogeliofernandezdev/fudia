// Package contracts publica cómo otros módulos avisan al personal sin depender
// de la implementación de Notifications.
package contracts

import (
	"context"

	"github.com/foods-platform/foods-backend/internal/modules/notifications/domain"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

type Notice = domain.Input
type CustomerNotice = domain.CustomerInput

// Publisher persists notices for the verified local scope. When called with
// the business transaction context, publication commits or rolls back with it.
// PublishCustomer writes the durable outbox consumed by Concierge.
type Publisher interface {
	Publish(context.Context, requestscope.Scope, Notice) error
	// PublishCustomer deja un aviso para el cliente de WhatsApp en la bandeja
	// de salida que Concierge reclama y envía.
	PublishCustomer(context.Context, requestscope.Scope, CustomerNotice) error
}

var (
	TableOrder            = domain.TableOrder
	CounterOrder          = domain.CounterOrder
	RemoteOrder           = domain.RemoteOrder
	ExternalDeliveryOrder = domain.ExternalDeliveryOrder
	BillRequested       = domain.BillRequested
	AssistanceRequested = domain.AssistanceRequested
	StaleAccount        = domain.StaleAccount
	OrderReady          = domain.OrderReady
	DeliveryUnassigned  = domain.DeliveryUnassigned
	// PayDetected: Fudia Pay detectó un pago de Yape o Plin para revisión en caja.
	PayDetected = domain.PaymentDetected
	// ReservationNoShow: una reserva venció su tolerancia sin que el cliente llegara.
	ReservationNoShow = domain.ReservationNoShow
	Money             = domain.Money
	// OrderReadyForCustomer devuelve false si el pedido no avisa al cliente.
	OrderReadyForCustomer = domain.OrderReadyForCustomer
	// OrderSentForCustomer devuelve false si falta el WhatsApp de la ronda.
	OrderSentForCustomer = domain.OrderSentForCustomer
	// OrderOnTheWayForCustomer devuelve false si el pedido no es delivery de WhatsApp.
	OrderOnTheWayForCustomer = domain.OrderOnTheWayForCustomer
	// DeliveryContactForCustomer devuelve false si el pedido no es delivery de Concierge.
	DeliveryContactForCustomer = domain.DeliveryContactForCustomer
	// OrderCompletedForCustomer devuelve false si falta la conversación del pedido cerrado.
	OrderCompletedForCustomer = domain.OrderCompletedForCustomer
	// OrderCancelledForCustomer devuelve false si falta la conversación del pedido cancelado.
	OrderCancelledForCustomer = domain.OrderCancelledForCustomer
)
