package domain

type PriceTask struct {
	PublicationID string `json:"publicationId"`
	Version       string `json:"version"`
}

type PriceSnapshot struct {
	ConnectionID string `json:"connectionId"`
	ProductID    string `json:"externalProductId"`
	Version      string `json:"version"`
	AppPrice     string `json:"appPrice"`
}

type PriceWork struct {
	LocalConnectionID, Provider string
	Snapshot                    PriceSnapshot
}
