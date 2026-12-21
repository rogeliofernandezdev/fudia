package domain

type ConnectionCredential struct {
	Revision    int64
	BasePath    string
	KeyVersion  *int
	Nonce       []byte
	Sealed      []byte
	OrderDigest []byte
	TokenDigest []byte
}

type OutboundCredentialInput struct {
	BasePath           *string `json:"basePath,omitempty"`
	Token              string  `json:"token,omitempty"`
	UseProviderDefault bool    `json:"useProviderDefault,omitempty"`
}
