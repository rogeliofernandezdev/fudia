package domain

import "time"

type SettlementConfirmation struct {
	Currency        string `json:"currency"`
	ConfirmedMinor  *int64 `json:"confirmedMinor"`
	AdjustmentMinor int64  `json:"adjustmentMinor"`
	Reference       string `json:"reference"`
}

type RecordedSettlement struct {
	SettlementConfirmation
	ConfirmedAt time.Time `json:"confirmedAt"`
}

type SettlementEntry struct {
	ID                 string              `json:"id"`
	OrderCode          string              `json:"orderCode"`
	ReceivedAt         time.Time           `json:"receivedAt"`
	Amounts            ExternalAmounts     `json:"amounts"`
	Lines              []ExternalOrderLine `json:"lines"`
	ProductNames       []string            `json:"productNames"`
	ProductLocalPrices []*int64            `json:"productLocalPrices"`
	EstimatedMinor     *int64              `json:"estimatedMinor"`
	Recorded           *RecordedSettlement `json:"recorded,omitempty"`
}

type SettlementPage struct {
	Items []SettlementEntry `json:"items"`
	Total int               `json:"total"`
}
