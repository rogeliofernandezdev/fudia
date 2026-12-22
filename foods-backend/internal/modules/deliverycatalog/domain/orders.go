package domain

import (
	"errors"
	"time"
)

var (
	ErrOrderCredential = errors.New("order credential already assigned")
	ErrOrderConflict   = errors.New("external order conflict")
	ErrOrderProduct    = errors.New("external order product not mapped")
)

type ExternalOrderLine struct {
	ProductID         string `json:"externalProductId"`
	Quantity          int    `json:"quantity"`
	UnitMinor         *int64 `json:"unitMinor"`
	OriginalUnitMinor *int64 `json:"originalUnitMinor,omitempty"`
	DiscountMinor     *int64 `json:"discountMinor,omitempty"`
	Note              string `json:"note,omitempty"`
}

type ExternalAmounts struct {
	Currency                  string `json:"currency"`
	TotalMinor                *int64 `json:"totalMinor"`
	DiscountMinor             *int64 `json:"discountMinor,omitempty"`
	TaxIncludedMinor          *int64 `json:"taxIncludedMinor,omitempty"`
	DeliveryMinor             *int64 `json:"deliveryMinor,omitempty"`
	TipMinor                  *int64 `json:"tipMinor,omitempty"`
	FeeMinor                  *int64 `json:"feeMinor,omitempty"`
	CommissionMinor           *int64 `json:"commissionMinor,omitempty"`
	CommissionTaxMinor        *int64 `json:"commissionTaxMinor,omitempty"`
	RestaurantCollectMinor    *int64 `json:"restaurantCollectMinor,omitempty"`
	RestaurantReceivableMinor *int64 `json:"restaurantReceivableMinor,omitempty"`
	RestaurantPayableMinor    *int64 `json:"restaurantPayableMinor,omitempty"`
}

// PrepaidOnPlatform reconoce el pedido que el cliente ya pagó en la app: la
// plataforma informa cero de forma explícita. Un importe ausente es desconocido.
func (a ExternalAmounts) PrepaidOnPlatform() bool {
	return a.RestaurantCollectMinor != nil && *a.RestaurantCollectMinor == 0
}

type ExternalOrderInput struct {
	ConnectionID string              `json:"connectionId"`
	ExternalID   string              `json:"externalOrderId"`
	CustomerName string              `json:"customerName,omitempty"`
	Notes        string              `json:"notes,omitempty"`
	CreatedAt    time.Time           `json:"createdAt"`
	Lines        []ExternalOrderLine `json:"lines"`
	Amounts      ExternalAmounts     `json:"amounts"`
}

type ExternalOrder struct {
	ID                 string             `json:"id"`
	Status             string             `json:"status"`
	OrderID            string             `json:"orderId,omitempty"`
	OrderStatus        string             `json:"orderStatus,omitempty"`
	Reason             string             `json:"reason,omitempty"`
	Business           string             `json:"businessName,omitempty"`
	ProviderName       string             `json:"providerName,omitempty"`
	OrganizationID     string             `json:"-"`
	LocationID         string             `json:"-"`
	Currency           string             `json:"-"`
	CurrencySymbol     string             `json:"-"`
	ProductNames       []string           `json:"productNames,omitempty"`
	ProductLocalPrices []*int64           `json:"productLocalPrices"`
	ReceivedAt         time.Time          `json:"receivedAt"`
	Input              ExternalOrderInput `json:"order"`
}
