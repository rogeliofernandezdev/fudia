// Package servicesign verifies HMAC-SHA256 signed service-to-service requests
// (Fudia Concierge → backend) with a timestamp window and replay protection.
//
// Canonical string (UTF-8, "\n" separated):
//
//	v1
//	<METHOD>
//	<request-target as sent: path and query>
//	<unix timestamp in seconds>
//	<nonce>
//	<hex sha256 of the raw body>
//
// X-Fudia-Signature carries "v1=" + hex(HMAC-SHA256(secret, canonical)).
package servicesign

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	HeaderTimestamp = "X-Fudia-Timestamp"
	HeaderNonce     = "X-Fudia-Nonce"
	HeaderSignature = "X-Fudia-Signature"
	// Window is the accepted clock difference in both directions.
	Window = 5 * time.Minute
	// maxBody bounds the body hashed by the verifier (the global body limit
	// is usually smaller).
	maxBody = 2 << 20
)

var (
	ErrNotConfigured = errors.New("service signature secret not configured")
	ErrUnauthorized  = errors.New("invalid service credential")
	ErrExpired       = errors.New("service request outside the time window")
	ErrReplayed      = errors.New("service request already used")
)

var noncePattern = regexp.MustCompile(`^[A-Za-z0-9_-]{16,64}$`)

// BodyHash returns the hex SHA-256 of body.
func BodyHash(body []byte) string {
	sum := sha256.Sum256(body)
	return hex.EncodeToString(sum[:])
}

// Canonical builds the signed string.
func Canonical(method, target, timestamp, nonce string, body []byte) string {
	return strings.Join([]string{"v1", strings.ToUpper(method), target, timestamp, nonce, BodyHash(body)}, "\n")
}

// Sign returns the X-Fudia-Signature value.
func Sign(secret, method, target, timestamp, nonce string, body []byte) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(Canonical(method, target, timestamp, nonce, body)))
	return "v1=" + hex.EncodeToString(mac.Sum(nil))
}

// ReplayStore remembers a signature digest until expiresAt. It returns false
// when the digest was already stored (a replay).
type ReplayStore interface {
	Remember(ctx context.Context, digest string, expiresAt time.Time) (bool, error)
}

// Verifier authenticates a request by signature or, only while LegacyEnabled
// returns true, by the static key in LegacyHeader (constant-time compare).
type Verifier struct {
	Secret        func() string
	LegacyEnabled func() bool
	LegacyHeader  string
	Replay        ReplayStore
	Now           func() time.Time
}

// Verify authenticates r. On success the body is restored for the handler.
func (v *Verifier) Verify(r *http.Request) error {
	secret := strings.TrimSpace(v.Secret())
	if secret == "" {
		return ErrNotConfigured
	}
	signature := strings.TrimSpace(r.Header.Get(HeaderSignature))
	if signature == "" {
		if v.LegacyEnabled != nil && v.LegacyEnabled() && v.LegacyHeader != "" {
			provided := strings.TrimSpace(r.Header.Get(v.LegacyHeader))
			if provided != "" && subtle.ConstantTimeCompare([]byte(secret), []byte(provided)) == 1 {
				return nil
			}
		}
		return ErrUnauthorized
	}
	timestamp := strings.TrimSpace(r.Header.Get(HeaderTimestamp))
	nonce := strings.TrimSpace(r.Header.Get(HeaderNonce))
	seconds, err := strconv.ParseInt(timestamp, 10, 64)
	if err != nil || !noncePattern.MatchString(nonce) {
		return ErrUnauthorized
	}
	now := time.Now
	if v.Now != nil {
		now = v.Now
	}
	signedAt := time.Unix(seconds, 0)
	if delta := now().Sub(signedAt); delta > Window || delta < -Window {
		return ErrExpired
	}
	var body []byte
	if r.Body != nil {
		body, err = io.ReadAll(io.LimitReader(r.Body, maxBody+1))
		_ = r.Body.Close()
		if err != nil || len(body) > maxBody {
			return ErrUnauthorized
		}
	}
	r.Body = io.NopCloser(bytes.NewReader(body))
	expected := Sign(secret, r.Method, r.RequestURI, timestamp, nonce, body)
	if subtle.ConstantTimeCompare([]byte(expected), []byte(signature)) != 1 {
		return ErrUnauthorized
	}
	digest := sha256.Sum256([]byte(signature))
	fresh, err := v.Replay.Remember(r.Context(), hex.EncodeToString(digest[:]), signedAt.Add(Window+time.Minute))
	if err != nil {
		return err
	}
	if !fresh {
		return ErrReplayed
	}
	return nil
}

// MemoryReplay is a process-local ReplayStore for tests and single-process
// tools. Production uses the PostgreSQL store shared by every replica.
type MemoryReplay struct {
	mu   sync.Mutex
	seen map[string]time.Time
}

func (m *MemoryReplay) Remember(_ context.Context, digest string, expiresAt time.Time) (bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.seen == nil {
		m.seen = map[string]time.Time{}
	}
	now := time.Now()
	for key, until := range m.seen {
		if now.After(until) {
			delete(m.seen, key)
		}
	}
	if _, ok := m.seen[digest]; ok {
		return false, nil
	}
	m.seen[digest] = expiresAt
	return true, nil
}
