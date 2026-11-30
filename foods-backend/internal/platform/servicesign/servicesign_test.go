package servicesign

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"
)

const secret = "concierge-test-secret"

func signed(method, target, body string, at time.Time, nonce string) *http.Request {
	r := httptest.NewRequest(method, target, strings.NewReader(body))
	ts := strconv.FormatInt(at.Unix(), 10)
	r.Header.Set(HeaderTimestamp, ts)
	r.Header.Set(HeaderNonce, nonce)
	r.Header.Set(HeaderSignature, Sign(secret, method, target, ts, nonce, []byte(body)))
	return r
}

func verifier(now time.Time, legacy bool) *Verifier {
	return &Verifier{Secret: func() string { return secret }, LegacyEnabled: func() bool { return legacy }, LegacyHeader: "X-Fudia-Concierge-Key", Replay: &MemoryReplay{}, Now: func() time.Time { return now }}
}

func TestSignedRequestIsAcceptedOnceAndBodyIsRestored(t *testing.T) {
	now := time.Unix(1_800_000_000, 0)
	v := verifier(now, false)
	req := signed("POST", "/v1/integrations/concierge/qr/orders?x=1", `{"items":[]}`, now, "nonce-0123456789abcdef")
	if err := v.Verify(req); err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(req.Body)
	if string(body) != `{"items":[]}` {
		t.Fatalf("body not restored: %q", body)
	}
	replay := signed("POST", "/v1/integrations/concierge/qr/orders?x=1", `{"items":[]}`, now, "nonce-0123456789abcdef")
	if err := v.Verify(replay); !errors.Is(err, ErrReplayed) {
		t.Fatalf("replay: %v", err)
	}
	retry := signed("POST", "/v1/integrations/concierge/qr/orders?x=1", `{"items":[]}`, now, "nonce-retry-0123456789")
	if err := v.Verify(retry); err != nil {
		t.Fatalf("a retry with a new nonce is a new request: %v", err)
	}
}

func TestSignatureCoversMethodPathQueryBodyAndTime(t *testing.T) {
	now := time.Unix(1_800_000_000, 0)
	v := verifier(now, false)
	tamper := []func(*http.Request){
		func(r *http.Request) { r.Method = "DELETE" },
		func(r *http.Request) { r.RequestURI = "/v1/integrations/concierge/other/orders?x=1" },
		func(r *http.Request) { r.RequestURI = "/v1/integrations/concierge/qr/orders?x=2" },
		func(r *http.Request) { r.Body = io.NopCloser(strings.NewReader(`{"items":[1]}`)) },
		func(r *http.Request) { r.Header.Set(HeaderTimestamp, strconv.FormatInt(now.Unix()+1, 10)) },
		func(r *http.Request) { r.Header.Set(HeaderNonce, "nonce-ffffffffffffffff") },
		func(r *http.Request) { r.Header.Set(HeaderSignature, "v1=00") },
	}
	for i, change := range tamper {
		req := signed("POST", "/v1/integrations/concierge/qr/orders?x=1", `{"items":[]}`, now, "nonce-"+strconv.Itoa(i)+"123456789abcdef")
		change(req)
		if err := v.Verify(req); !errors.Is(err, ErrUnauthorized) {
			t.Errorf("tamper %d accepted: %v", i, err)
		}
	}
}

func TestTimestampWindow(t *testing.T) {
	now := time.Unix(1_800_000_000, 0)
	v := verifier(now, false)
	for _, offset := range []time.Duration{-6 * time.Minute, 6 * time.Minute} {
		req := signed("GET", "/v1/integrations/concierge/notices/pending", "", now.Add(offset), "nonce-window-"+strconv.Itoa(int(offset.Seconds()))+"000000")
		if err := v.Verify(req); !errors.Is(err, ErrExpired) {
			t.Errorf("offset %v: %v", offset, err)
		}
	}
	req := signed("GET", "/v1/integrations/concierge/notices/pending", "", now.Add(-4*time.Minute), "nonce-window-inside-0001")
	if err := v.Verify(req); err != nil {
		t.Fatalf("inside window: %v", err)
	}
}

func TestLegacyKeyOnlyWhenEnabled(t *testing.T) {
	now := time.Unix(1_800_000_000, 0)
	legacy := httptest.NewRequest("GET", "/v1/integrations/concierge/notices/pending", nil)
	legacy.Header.Set("X-Fudia-Concierge-Key", secret)
	if err := verifier(now, false).Verify(legacy); !errors.Is(err, ErrUnauthorized) {
		t.Fatalf("legacy accepted while disabled: %v", err)
	}
	if err := verifier(now, true).Verify(legacy); err != nil {
		t.Fatalf("legacy rejected while enabled: %v", err)
	}
	wrong := httptest.NewRequest("GET", "/v1/integrations/concierge/notices/pending", nil)
	wrong.Header.Set("X-Fudia-Concierge-Key", secret+"x")
	if err := verifier(now, true).Verify(wrong); !errors.Is(err, ErrUnauthorized) {
		t.Fatal("wrong legacy key accepted")
	}
	empty := &Verifier{Secret: func() string { return "" }, Replay: &MemoryReplay{}}
	if err := empty.Verify(legacy); !errors.Is(err, ErrNotConfigured) {
		t.Fatalf("missing secret: %v", err)
	}
}

// TestCanonicalVector pins the format shared with fudia-concierge
// (tests/test_request_signing.py uses the same vector).
func TestCanonicalVector(t *testing.T) {
	got := Sign("vector-secret", "post", "/v1/integrations/concierge/abc/orders?limit=2", "1800000000", "vector-nonce-0000000001", []byte(`{"a":1}`))
	const want = "v1=c53a246dc57d499c16cf8a1e4bf6df9d29e5e9b305942c43dd1db649165c55ae"
	if got != want {
		t.Fatalf("vector changed: %s", got)
	}
}
