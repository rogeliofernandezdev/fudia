package domain

type BillRequestInput struct {
	ConversationID string `json:"conversationId"`
	CustomerPhone  string `json:"customerPhone"`
	// RequestID identifica idempotentemente una solicitud de cuenta: repetirlo
	// devuelve la cuenta vigente sin registrar otra solicitud.
	RequestID string `json:"requestId"`
}
type SettingsView struct {
	Active            bool   `json:"active"`
	OrganizationName  string `json:"organizationName"`
	LocationName      string `json:"locationName"`
	ManagedByPlatform bool   `json:"managedByPlatform"`
}
type HandoffView struct {
	ID             string  `json:"id"`
	TableID        string  `json:"tableId"`
	TableName      string  `json:"tableName"`
	ConversationID string  `json:"conversationId"`
	CustomerPhone  string  `json:"customerPhone"`
	Reason         string  `json:"reason"`
	Status         string  `json:"status"`
	RequestedAt    string  `json:"requestedAt"`
	ResolvedAt     *string `json:"resolvedAt"`
	ResolvedByName *string `json:"resolvedByName"`
}
type HandoffInput struct {
	ConversationID string `json:"conversationId"`
	CustomerPhone  string `json:"customerPhone"`
	Reason         string `json:"reason"`
}

// FeeTierView es un rango de tarifa: hasta MaxDistanceKm cuesta Fee.
type FeeTierView struct {
	MaxDistanceKm string `json:"maxDistanceKm"`
	Fee           string `json:"fee"`
}

// DeliveryOptions describe cómo puede recibir su pedido un cliente cuya
// atención en mesa terminó. Recojo siempre está disponible; delivery requiere
// ubicación del local y al menos un rango de tarifa.
type DeliveryOptions struct {
	LocationName      string        `json:"locationName"`
	LocationAddress   string        `json:"locationAddress"`
	LocationPhone     string        `json:"locationPhone"`
	CurrencySymbol    string        `json:"currencySymbol"`
	PickupAvailable   bool          `json:"pickupAvailable"`
	DeliveryAvailable bool          `json:"deliveryAvailable"`
	MaxDistanceKm     string        `json:"maxDistanceKm"`
	Tiers             []FeeTierView `json:"tiers"`
}
type DeliveryQuoteInput struct {
	Latitude  *float64 `json:"latitude"`
	Longitude *float64 `json:"longitude"`
}
type DeliveryQuote struct {
	Covered        bool   `json:"covered"`
	DistanceKm     string `json:"distanceKm"`
	Fee            string `json:"fee"`
	MaxDistanceKm  string `json:"maxDistanceKm"`
	CurrencySymbol string `json:"currencySymbol"`
}

// OrderStatusView indica a Concierge si la atención de su pedido sigue activa.
type OrderStatusView struct {
	CanRequestBill      bool              `json:"canRequestBill"`
	SupportsAdditions   bool              `json:"supportsAdditions"`
	RequiresPreparation bool              `json:"requiresPreparation"`
	Items               []OrderStatusItem `json:"items"`
	OrderID           string            `json:"orderId"`
	Code              string            `json:"code"`
	Channel           string            `json:"channel"`
	Status            string            `json:"status"`
	Subtotal          string            `json:"subtotal"`
	DeliveryFee       string            `json:"deliveryFee"`
	Total             string            `json:"total"`
	PaymentStatus     string            `json:"paymentStatus"`
	Active            bool              `json:"active"`
	// Delivery es el seguimiento del reparto; solo en pedidos de delivery.
	Delivery *DeliveryTracking `json:"delivery,omitempty"`
}

// TrackingPoint es una coordenada del seguimiento.
type TrackingPoint struct {
	Latitude  float64 `json:"latitude"`
	Longitude float64 `json:"longitude"`
}

// DeliveryTracking es el seguimiento del reparto que el cliente ve en el chat:
// de dónde sale el pedido, a dónde va y, si el repartidor comparte su
// ubicación, por dónde va. DispatchStatus vacío: delivery propio del local.
type DeliveryTracking struct {
	DispatchStatus     string         `json:"dispatchStatus"`
	PartnerName        string         `json:"partnerName"`
	OriginName         string         `json:"originName"`
	OriginAddress      string         `json:"originAddress"`
	Origin             *TrackingPoint `json:"origin"`
	DestinationAddress string         `json:"destinationAddress"`
	Destination        *TrackingPoint `json:"destination"`
	Courier            *TrackingPoint `json:"courier"`
	CourierLocatedAt   string         `json:"courierLocatedAt,omitempty"`
	AcceptedAt         string         `json:"acceptedAt,omitempty"`
	PickedUpAt         string         `json:"pickedUpAt,omitempty"`
	DeliveredAt        string         `json:"deliveredAt,omitempty"`
}

type OrderStatusItem struct {
	Options   []string `json:"options"`
	ProductID string   `json:"productId"`
	Name      string   `json:"name"`
	Qty       string   `json:"qty"`
	UnitPrice string   `json:"unitPrice"`
	Note      string   `json:"note"`
}

// DeliveryFeesView es la configuración administrativa del local actual.
type DeliveryFeesView struct {
	LocationName   string        `json:"locationName"`
	HasCoordinates bool          `json:"hasCoordinates"`
	CurrencySymbol string        `json:"currencySymbol"`
	Tiers          []FeeTierView `json:"tiers"`
}
type DeliveryFeeTierInput struct {
	MaxDistanceKm float64 `json:"maxDistanceKm"`
	Fee           float64 `json:"fee"`
}
type DeliveryFeesInput struct {
	Tiers []DeliveryFeeTierInput `json:"tiers"`
}
