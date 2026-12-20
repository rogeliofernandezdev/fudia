package domain

import "errors"

const (
	Warigoo    = "warigoo"
	Pending    = "pending"
	Registered = "registered"
	Published  = "published"
	Failed     = "failed"
)

var ErrNotFound = errors.New("delivery catalog record not found")
var ErrLinkConflict = errors.New("delivery catalog connection already exists")

type Connection struct {
	ID           string `json:"id"`
	CompanyID    string `json:"companyId"`
	Provider     string `json:"provider"`
	BusinessName string `json:"businessName"`
	RemoteID     string `json:"-"`
	LocationID   string `json:"-"`
}

type Publication struct {
	ID           string `json:"id"`
	ConnectionID string `json:"connectionId"`
	ProductID    string `json:"productId"`
	AppPrice     string `json:"appPrice"`
	Status       string `json:"status"`
	Name         string `json:"-"`
	Description  string `json:"-"`
	IsAvailable  bool   `json:"-"`
	RemoteID     string `json:"-"`
	LocationID   string `json:"-"`
}

type Confirmation struct {
	ConnectionID      string `json:"connectionId"`
	PublicationID     string `json:"publicationId"`
	ExternalProductID string `json:"externalProductId"`
	Status            string `json:"status"`
}

type Workspace struct {
	Enabled      bool          `json:"enabled"`
	Connections  []Connection  `json:"connections"`
	Publications []Publication `json:"publications"`
}
