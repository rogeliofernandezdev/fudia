package domain

type OrderProgressTask struct {
	ReceiptID string `json:"receiptId"`
	Version   string `json:"version"`
}
type OrderProgress struct {
	ConnectionID      string            `json:"connectionId"`
	ExternalOrderID   string            `json:"externalOrderId"`
	Version           string            `json:"version"`
	Status            string            `json:"status"`
	Reason            string            `json:"reason,omitempty"`
	InventoryVersions map[string]string `json:"inventoryVersions,omitempty"`
}
type OrderProgressWork struct {
	LocalConnectionID, Provider string
	Snapshot                    OrderProgress
}
