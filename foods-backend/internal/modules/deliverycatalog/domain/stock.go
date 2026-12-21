package domain

import (
	"errors"
	"time"
)

var ErrStockUnsupported = errors.New("inventory capability not verified")

type StockSnapshot struct {
	ConnectionID string  `json:"connectionId"`
	ProductID    string  `json:"externalProductId"`
	Version      string  `json:"version"`
	Available    bool    `json:"available"`
	Quantity     *string `json:"quantity"`
	Unit         *string `json:"unit"`
}

type StockResult struct {
	Version string `json:"version"`
	Status  string `json:"status"`
}

type StockWork struct {
	Revision                                           int64
	Provider, OrganizationID, LocationID, ConnectionID string
	ProductID, Unit, LocalConnectionID                 string
}

type StockTask struct {
	PublicationID string `json:"publicationId"`
	Version       string `json:"version"`
}

type StockSummary struct {
	Pending   int        `json:"pending"`
	Failed    int        `json:"failed"`
	Confirmed *time.Time `json:"confirmedAt,omitempty"`
}
