package domain

import (
	"net/url"
	"regexp"
	"strconv"
	"strings"
)

var providerCode = regexp.MustCompile(`^[a-z][a-z0-9-]{1,39}$`)

const DefaultProviderAPIPath = "/api/v1/integrations/fudia"

// LocalWarigooBasePath accepts only an explicitly configured HTTP loopback API.
func LocalWarigooBasePath(raw string) string {
	raw = strings.TrimRight(strings.TrimSpace(raw), "/")
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "http" || u.Hostname() != "127.0.0.1" || u.User != nil ||
		u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || u.EscapedPath() != DefaultProviderAPIPath {
		return ""
	}
	port, err := strconv.Atoi(u.Port())
	if err != nil || port < 1 || port > 65535 {
		return ""
	}
	return raw
}

func ValidProvider(code string) bool { return providerCode.MatchString(code) }

type Provider struct {
	Code           string `json:"code"`
	Name           string `json:"name"`
	PriceStepCents int    `json:"priceStepCents"`
	BasePath       string `json:"basePath,omitempty"`
}

type ProviderConfig struct {
	Provider
	Origin       string        `json:"origin"`
	Revision     int64         `json:"-"`
	Verification *Verification `json:"verification,omitempty"`
	Enabled      bool          `json:"enabled"`
	KeyVersion   int           `json:"-"`
	Nonce        []byte        `json:"-"`
	Sealed       []byte        `json:"-"`
}

type ProviderDraft struct {
	Provider
	Origin        string `json:"origin"`
	Enabled       bool   `json:"enabled"`
	OutboundToken string `json:"outboundToken"`
	CallbackToken string `json:"callbackToken"`
}
