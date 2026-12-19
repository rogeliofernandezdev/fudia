package domain

import "strings"

// Avisos al cliente por WhatsApp. Concierge redacta el mensaje; aquí solo
// viajan los hechos del pedido.
const CustomerOrderReady = "order_ready"

// CustomerOrderSent avisa que el personal envió a Cocina lo que el cliente pidió
// por WhatsApp (los pedidos del bot esperan «Enviar comanda»).
const CustomerOrderSent = "order_sent"

// CustomerOrderOnTheWay avisa que el pedido de delivery salió del local
// (el personal lo despachó o la central de Delivery Fudia lo recogió).
const CustomerOrderOnTheWay = "order_on_the_way"

// CustomerDeliveryContact pide al cliente que se comunique: el motorizado de la
// central llegó a la dirección, llamó y no logró ubicarlo («No pude entregar»).
const CustomerDeliveryContact = "delivery_contact_request"

// CustomerOrderCompleted avisa al cliente que su pago se registró con éxito y
// cierra la atención con un agradecimiento.
const CustomerOrderCompleted = "order_completed"

// CustomerOrderCancelled avisa al cliente que su pedido fue cancelado por el
// local para cerrar el seguimiento y permitirle hacer un nuevo pedido.
const CustomerOrderCancelled = "order_cancelled"

// Formas de entrega de los avisos al cliente.
// «Pedido listo» avisa en mostrador, recojo y delivery; «en preparación» también en mesa.
const (
	FulfillmentCounter  = "counter"
	FulfillmentPickup   = "pickup"
	FulfillmentTable    = "table"
	FulfillmentDelivery = "delivery"
)

// CustomerInput registra un aviso pendiente para el cliente de una conversación.
type CustomerInput struct {
	Kind, OrderID, CustomerPhone, ConversationID string
	// DedupeKey distingue los avisos de un mismo pedido y tipo (una ronda enviada).
	DedupeKey string
}

// CustomerNotice es un aviso reclamado por Concierge para enviarlo.
type CustomerNotice struct {
	RoutingKey       string `json:"channelKey"`
	Recipient        string `json:"recipient"`
	ID               string `json:"id"`
	Kind             string `json:"kind"`
	OrderID          string `json:"orderId"`
	OrderCode        string `json:"orderCode"`
	Fulfillment      string `json:"fulfillment"`
	CustomerPhone    string `json:"customerPhone"`
	ConversationID   string `json:"conversationId"`
	OrganizationName string `json:"organizationName"`
	LocationName     string `json:"locationName"`
	CreatedAt        string `json:"createdAt"`
}

// FulfillmentFor traduce el canal del pedido; vacío si el canal no avisa al cliente.
func FulfillmentFor(channel string) string {
	switch channel {
	case "mostrador":
		return FulfillmentCounter
	case "recojo":
		return FulfillmentPickup
	case "delivery":
		return FulfillmentDelivery
	}
	return ""
}

// OrderReadyForCustomer arma el aviso «pedido listo» para mostrador, recojo o
// delivery con una conversación de Concierge identificada.
func OrderReadyForCustomer(orderID, channel, phone, conversationID string) (CustomerInput, bool) {
	in := CustomerInput{
		Kind: CustomerOrderReady, OrderID: strings.TrimSpace(orderID),
		CustomerPhone: strings.TrimSpace(phone), ConversationID: strings.TrimSpace(conversationID),
	}
	ok := FulfillmentFor(channel) != "" && in.OrderID != "" &&
		len(in.CustomerPhone) <= 32 && in.ConversationID != "" && len(in.ConversationID) <= 160
	return in, ok
}

// ChannelFulfillment traduce cualquier canal del pedido a su forma de entrega.
func ChannelFulfillment(channel string) string {
	switch channel {
	case "mostrador":
		return FulfillmentCounter
	case "recojo":
		return FulfillmentPickup
	case "delivery":
		return FulfillmentDelivery
	}
	return FulfillmentTable
}

// OrderOnTheWayForCustomer arma el aviso «va en camino» solo para delivery con
// un cliente de WhatsApp identificado; se avisa una vez por pedido.
func OrderOnTheWayForCustomer(orderID, channel, phone, conversationID string) (CustomerInput, bool) {
	in := CustomerInput{
		Kind: CustomerOrderOnTheWay, OrderID: strings.TrimSpace(orderID),
		CustomerPhone: strings.TrimSpace(phone), ConversationID: strings.TrimSpace(conversationID),
	}
	ok := channel == "delivery" && in.OrderID != "" &&
		len(in.CustomerPhone) <= 32 && in.ConversationID != "" && len(in.ConversationID) <= 160
	return in, ok
}

// DeliveryContactForCustomer arma el aviso «comunícate con el repartidor» solo
// para delivery con un cliente de Concierge identificado; se avisa una vez por pedido.
func DeliveryContactForCustomer(orderID, channel, phone, conversationID string) (CustomerInput, bool) {
	in, ok := OrderOnTheWayForCustomer(orderID, channel, phone, conversationID)
	in.Kind = CustomerDeliveryContact
	return in, ok
}

// OrderSentForCustomer arma el aviso «en preparación» para el WhatsApp que pidió
// una ronda (key) cuando el personal la envía a Cocina.
func OrderSentForCustomer(orderID, phone, conversationID, key string) (CustomerInput, bool) {
	in := CustomerInput{
		Kind: CustomerOrderSent, OrderID: strings.TrimSpace(orderID),
		CustomerPhone: strings.TrimSpace(phone), ConversationID: strings.TrimSpace(conversationID),
		DedupeKey: strings.TrimSpace(key),
	}
	ok := in.OrderID != "" && len(in.CustomerPhone) <= 32 &&
		in.ConversationID != "" && len(in.ConversationID) <= 160 && len(in.DedupeKey) <= 200
	return in, ok
}

// OrderCompletedForCustomer arma el aviso final al registrarse el pago y cerrar
// la atención; deduplica por conversación para avisar una vez a cada chat que
// participó en el pedido.
func OrderCompletedForCustomer(orderID, phone, conversationID string) (CustomerInput, bool) {
	conv := strings.TrimSpace(conversationID)
	in := CustomerInput{
		Kind: CustomerOrderCompleted, OrderID: strings.TrimSpace(orderID),
		CustomerPhone: strings.TrimSpace(phone), ConversationID: conv,
		DedupeKey: conv,
	}
	ok := in.OrderID != "" && len(in.CustomerPhone) <= 32 &&
		in.ConversationID != "" && len(in.ConversationID) <= 160
	return in, ok
}

// OrderCancelledForCustomer arma el aviso cuando el personal cancela un pedido;
// deduplica por conversación para avisar una vez a cada chat participante.
func OrderCancelledForCustomer(orderID, phone, conversationID string) (CustomerInput, bool) {
	in, ok := OrderCompletedForCustomer(orderID, phone, conversationID)
	in.Kind = CustomerOrderCancelled
	return in, ok
}
