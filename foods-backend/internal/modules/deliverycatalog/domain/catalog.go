package domain

import "errors"

const (
	Pending    = "pending"
	Registered = "registered"
	Published  = "published"
	Failed     = "failed"
)

var ErrNotFound = errors.New("delivery catalog record not found")
var ErrLinkConflict = errors.New("delivery catalog connection already exists")

type Connection struct {
	ID                        string        `json:"id"`
	CompanyID                 string        `json:"companyId"`
	Provider                  string        `json:"provider"`
	BasePath                  string        `json:"basePath"`
	StockEnabled              bool          `json:"stockEnabled"`
	Active                    bool          `json:"active"`
	OutboundConfigured        bool          `json:"outboundConfigured"`
	OrderCredentialConfigured bool          `json:"orderCredentialConfigured"`
	Verification              *Verification `json:"verification,omitempty"`
	BusinessName              string        `json:"businessName"`
	RemoteID                  string        `json:"-"`
	LocationID                string        `json:"-"`
}

type Publication struct {
	ID              string `json:"id"`
	ConnectionID    string `json:"connectionId"`
	ProductID       string `json:"productId"`
	AppPrice        string `json:"appPrice"`
	PendingAppPrice string `json:"pendingAppPrice,omitempty"`
	PriceSyncStatus string `json:"priceSyncStatus,omitempty"`
	Status          string `json:"status"`
	Provider        string `json:"-"`
	Name            string `json:"-"`
	Description     string `json:"-"`
	IsAvailable     bool   `json:"-"`
	RemoteID        string `json:"-"`
	LocationID      string `json:"-"`
}

type Confirmation struct {
	ConnectionID      string `json:"connectionId"`
	PublicationID     string `json:"publicationId"`
	ExternalProductID string `json:"externalProductId"`
	ProviderProductID string `json:"providerProductId,omitempty"`
	Status            string `json:"status"`
}

type Workspace struct {
	Providers    []Provider    `json:"providers"`
	Enabled      bool          `json:"enabled"`
	Connections  []Connection  `json:"connections"`
	Publications []Publication `json:"publications"`
}

type CandidateRow struct {
	ProductID    string
	Name         string
	Description  string
	Price        string
	CategoryName string
	IsCombo      bool
	HasModifiers bool
}

type PublicationCandidate struct {
	ProductID       string `json:"productId"`
	Name            string `json:"name"`
	CategoryName    string `json:"categoryName,omitempty"`
	Price           string `json:"price"`
	Eligible        bool   `json:"eligible"`
	Reason          string `json:"reason,omitempty"`
	Status          string `json:"status,omitempty"`
	PublicationID   string `json:"publicationId,omitempty"`
	AppPrice        string `json:"appPrice,omitempty"`
	PendingAppPrice string `json:"pendingAppPrice,omitempty"`
	PriceSyncStatus string `json:"priceSyncStatus,omitempty"`
}

type CandidateList struct {
	Items   []PublicationCandidate `json:"items"`
	Page    int                    `json:"page"`
	HasMore bool                   `json:"hasMore"`
}

type CandidateFilter struct {
	ConnectionIDs []string
	Search        string
	CategoryID    string
	Status        string
	Page          int
}

type CandidateDestinationRow struct {
	ConnectionID    string
	ProviderName    string
	PriceStepCents  int
	Status          string
	PublicationID   string
	AppPrice        string
	PendingAppPrice string
	PriceSyncStatus string
}

type CandidateProductRow struct {
	CandidateRow
	Destinations []CandidateDestinationRow
}

type CandidateDestination struct {
	ConnectionID    string `json:"connectionId"`
	Eligible        bool   `json:"eligible"`
	Reason          string `json:"reason,omitempty"`
	Status          string `json:"status,omitempty"`
	PublicationID   string `json:"publicationId,omitempty"`
	AppPrice        string `json:"appPrice,omitempty"`
	PendingAppPrice string `json:"pendingAppPrice,omitempty"`
	PriceSyncStatus string `json:"priceSyncStatus,omitempty"`
}

type CandidateProduct struct {
	ProductID    string                 `json:"productId"`
	Name         string                 `json:"name"`
	CategoryName string                 `json:"categoryName,omitempty"`
	Price        string                 `json:"price"`
	Destinations []CandidateDestination `json:"destinations"`
}

type CandidatePage struct {
	Items   []CandidateProduct `json:"items"`
	Page    int                `json:"page"`
	HasMore bool               `json:"hasMore"`
}

type BatchPublishItem struct {
	ProductID string `json:"productId"`
	AppPrice  string `json:"appPrice,omitempty"`
}

type BatchPublishFailure struct {
	ProductID string `json:"productId"`
	Code      string `json:"code"`
	Message   string `json:"message"`
}

type BatchPublishResult struct {
	Publications []Publication         `json:"publications"`
	Skipped      []BatchPublishFailure `json:"skipped"`
}
