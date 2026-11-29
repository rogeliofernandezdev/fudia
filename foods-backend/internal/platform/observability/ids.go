package observability

import (
	"crypto/rand"
	"encoding/hex"
)

// Bounds for identifiers received from callers (X-Request-ID, X-Correlation-ID).
// Anything else is ignored and replaced by a generated value, so a header can
// never inject separators, control characters or unbounded text into logs.
const (
	minExternalIDLength = 8
	maxExternalIDLength = 64
)

// ExternalID returns value when it is an acceptable caller-supplied identifier
// (8–64 characters from [A-Za-z0-9._:-]) and "" otherwise.
func ExternalID(value string) string {
	if len(value) < minExternalIDLength || len(value) > maxExternalIDLength {
		return ""
	}
	for i := 0; i < len(value); i++ {
		c := value[i]
		switch {
		case c >= 'a' && c <= 'z', c >= 'A' && c <= 'Z', c >= '0' && c <= '9', c == '-', c == '_', c == '.', c == ':':
		default:
			return ""
		}
	}
	return value
}

// randomHex returns n random bytes in lowercase hex, never all zeros (W3C
// trace and span identifiers forbid the zero value).
func randomHex(n int) string {
	value := make([]byte, n)
	for {
		if _, err := rand.Read(value); err != nil {
			return ""
		}
		for _, b := range value {
			if b != 0 {
				return hex.EncodeToString(value)
			}
		}
	}
}

// NewTraceID returns a W3C trace identifier (32 hex characters).
func NewTraceID() string { return randomHex(16) }

// NewJobID returns a random identifier for one background pass.
func NewJobID() string { return randomHex(16) }
