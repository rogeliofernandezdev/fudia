package httpapi

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

type countingLimiter struct {
	mu      sync.Mutex
	buckets map[string]int
}

func (c *countingLimiter) Allow(_ context.Context, bucket string, limit int, _ time.Duration) (bool, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.buckets == nil {
		c.buckets = map[string]int{}
	}
	c.buckets[bucket]++
	return c.buckets[bucket] <= limit, nil
}

func TestClassifyEdge(t *testing.T) {
	cases := map[string]struct {
		rule  string
		token string
		ok    bool
	}{
		"/v1/public/tables/qr-1":                                    {"public.table", "qr-1", true},
		"/v1/public/delivery-courier/c-1/location":                  {"public.courier", "c-1", true},
		"/v1/integrations/concierge/qr-2/orders":                    {"integrations", "qr-2", true},
		"/v1/integrations/concierge/notices/pending":                {"integrations", "", true},
		"/v1/integrations/concierge/delivery-messages/x/dispatched": {"integrations", "", true},
		"/v1/mobile/pair":                                           {"mobile.pair", "", true},
		"/v1/mobile/pair/scan":                                      {"mobile.pair", "", true},
		"/v1/delivery-partner/auth/login":                           {"partner.login", "", true},
		"/v1/admin/orders":                                          {"", "", false},
		"/v1/auth/login":                                            {"", "", false},
	}
	for path, want := range cases {
		rule, token, ok := ClassifyEdge(httptest.NewRequest("GET", path, nil))
		if ok != want.ok || rule.Name != want.rule || token != want.token {
			t.Errorf("%s: got %q %q %v", path, rule.Name, token, ok)
		}
	}
	device := httptest.NewRequest("POST", "/v1/mobile/notifications", nil)
	device.Header.Set("Authorization", "Bearer dev-token")
	if rule, token, _ := ClassifyEdge(device); rule.Name != "mobile.device" || token != "dev-token" {
		t.Fatalf("device: %q %q", rule.Name, token)
	}
}

func TestClientIPUsesTrustedHopOnly(t *testing.T) {
	r := httptest.NewRequest("GET", "/", nil)
	r.RemoteAddr = "169.254.1.1:1234"
	r.Header.Add("X-Forwarded-For", "6.6.6.6, 203.0.113.7")
	if got := ClientIP(r, 1); got != "203.0.113.7" {
		t.Fatalf("hop 1: %s", got)
	}
	if got := ClientIP(r, 2); got != "6.6.6.6" {
		t.Fatalf("hop 2: %s", got)
	}
	if got := ClientIP(r, 0); got != "169.254.1.1" {
		t.Fatalf("no proxy: %s", got)
	}
	if got := ClientIP(r, 3); got != "169.254.1.1" {
		t.Fatalf("missing hops must fall back to the socket: %s", got)
	}
}

func TestEdgeLimitsReturns429WithRetryAfterAndHashesTokens(t *testing.T) {
	limiter := &countingLimiter{}
	handler := EdgeLimits(limiter, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(204) }))
	var last *httptest.ResponseRecorder
	for range 21 {
		r := httptest.NewRequest("POST", "/v1/mobile/pair", nil)
		r.Header.Set("X-Forwarded-For", "198.51.100.4")
		last = httptest.NewRecorder()
		handler.ServeHTTP(last, r)
	}
	if last.Code != 429 || last.Header().Get("Retry-After") != "60" {
		t.Fatalf("pairing flood: %d %q", last.Code, last.Header().Get("Retry-After"))
	}
	other := httptest.NewRequest("POST", "/v1/mobile/pair", nil)
	other.Header.Set("X-Forwarded-For", "198.51.100.5")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, other)
	if rec.Code != 204 {
		t.Fatalf("another client must not share the bucket: %d", rec.Code)
	}
	for range 121 {
		r := httptest.NewRequest("POST", "/v1/public/delivery-courier/secret-courier-token/location", nil)
		rec = httptest.NewRecorder()
		handler.ServeHTTP(rec, r)
	}
	if rec.Code != 429 {
		t.Fatalf("courier token budget: %d", rec.Code)
	}
	for bucket := range limiter.buckets {
		if strings.Contains(bucket, "secret-courier-token") {
			t.Fatalf("raw capability stored in bucket %q", bucket)
		}
	}
	admin := httptest.NewRecorder()
	handler.ServeHTTP(admin, httptest.NewRequest("GET", "/v1/admin/orders", nil))
	if admin.Code != 204 {
		t.Fatal("session routes are limited by identity, not here")
	}
}

func TestLimitBodies(t *testing.T) {
	var seen string
	handler := LimitBodies(BodyLimits{Default: 16, Upload: 64}, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		data, err := io.ReadAll(r.Body)
		if err != nil {
			w.WriteHeader(400)
			return
		}
		seen = string(data)
		w.WriteHeader(204)
	}))
	serve := func(path, body string, chunked bool) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", path, strings.NewReader(body))
		if chunked {
			r.ContentLength = -1
		}
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, r)
		return rec
	}
	if rec := serve("/v1/admin/orders", `{"a":1}`, false); rec.Code != 204 || seen != `{"a":1}` {
		t.Fatalf("small body: %d %q", rec.Code, seen)
	}
	for _, chunked := range []bool{false, true} {
		rec := serve("/v1/admin/orders", strings.Repeat("x", 17), chunked)
		var out struct{ Code, Message string }
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		if rec.Code != 413 || out.Code != "request_too_large" || !strings.Contains(out.Message, "tamaño") {
			t.Fatalf("chunked=%v: %d %s", chunked, rec.Code, rec.Body.String())
		}
	}
	if rec := serve("/v1/admin/products/p-1/image", strings.Repeat("x", 40), false); rec.Code != 204 {
		t.Fatalf("upload keeps its larger limit: %d", rec.Code)
	}
	if rec := serve("/v1/admin/products/p-1/image", strings.Repeat("x", 65), false); rec.Code != 413 {
		t.Fatalf("upload over limit: %d", rec.Code)
	}
	if rec := serve("/v1/admin/products/p-1/image", strings.Repeat("x", 65), true); rec.Code != 400 {
		t.Fatalf("streamed upload over limit must fail while reading: %d", rec.Code)
	}
}
