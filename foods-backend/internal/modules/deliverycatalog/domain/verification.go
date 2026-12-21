package domain

import "time"

const (
	ContractVersion             = "1.0.0"
	CapabilityPairing           = "connections.confirm"
	CapabilityPublication       = "catalog.publish"
	CapabilityPublicationResult = "catalog.result"
	CapabilityPrice             = "catalog.price"
	CapabilityStock             = "inventory.availability"
	CapabilityOrderStatus       = "orders.status"
	CapabilityOrders            = "orders.receive"
)

type Capabilities struct {
	Version      string   `json:"version"`
	Operations   []string `json:"operations"`
	ConnectionID string   `json:"connectionId,omitempty"`
}

type Verification struct {
	Level      string        `json:"level"`
	Code       string        `json:"code"`
	CheckedAt  time.Time     `json:"checkedAt"`
	HTTPStatus int           `json:"httpStatus,omitempty"`
	Contract   *Capabilities `json:"contract,omitempty"`
}

type ProviderTestInput struct {
	Origin        string `json:"origin,omitempty"`
	OutboundToken string `json:"outboundToken,omitempty"`
}

type ConnectionTestInput struct {
	BasePath string `json:"basePath,omitempty"`
	Token    string `json:"token,omitempty"`
}
