package httpapi

import (
	"crypto/rand"
	"encoding/hex"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/foods-platform/foods-backend/internal/platform/servicesign"
)

// TestConciergeSignedRequestsAndReplay recorre las rutas reales con el almacén
// anti-replay de PostgreSQL: firma válida, repetición, clave estática con y sin
// modo heredado, ventana de tiempo y dos réplicas recibiendo la misma firma.
func TestConciergeSignedRequestsAndReplay(t *testing.T) {
	pool := integrationPool(t)
	t.Setenv("FUDIA_CONCIERGE_API_KEY", "concierge-signing-secret")
	t.Setenv("FUDIA_CONCIERGE_LEGACY_AUTH", "")
	routes := New(pool).Routes()
	replica := New(pool).Routes()
	const target = "/v1/integrations/concierge/notices/pending?limit=1"
	sign := func(at time.Time) *http.Request {
		nonce := make([]byte, 12)
		_, _ = rand.Read(nonce)
		req := httptest.NewRequest("GET", target, nil)
		ts := strconv.FormatInt(at.Unix(), 10)
		n := hex.EncodeToString(nonce)
		req.Header.Set(servicesign.HeaderTimestamp, ts)
		req.Header.Set(servicesign.HeaderNonce, n)
		req.Header.Set(servicesign.HeaderSignature, servicesign.Sign("concierge-signing-secret", "GET", target, ts, n, nil))
		return req
	}
	serve := func(h http.Handler, req *http.Request) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}
	first := sign(time.Now())
	if rec := serve(routes, first); rec.Code != 200 {
		t.Fatalf("signed request: %d %s", rec.Code, rec.Body.String())
	}
	again := httptest.NewRequest("GET", target, nil)
	again.Header = first.Header.Clone()
	if rec := serve(replica, again); rec.Code != 401 || !strings.Contains(rec.Body.String(), "concierge_request_replayed") {
		t.Fatalf("replay on another replica: %d %s", rec.Code, rec.Body.String())
	}
	if rec := serve(routes, sign(time.Now().Add(-6*time.Minute))); rec.Code != 401 || !strings.Contains(rec.Body.String(), "concierge_request_expired") {
		t.Fatalf("expired: %d %s", rec.Code, rec.Body.String())
	}
	legacy := func() *http.Request {
		req := httptest.NewRequest("GET", target, nil)
		req.Header.Set("X-Fudia-Concierge-Key", "concierge-signing-secret")
		return req
	}
	if rec := serve(routes, legacy()); rec.Code != 401 {
		t.Fatalf("static key without legacy mode: %d", rec.Code)
	}
	t.Setenv("FUDIA_CONCIERGE_LEGACY_AUTH", "true")
	if rec := serve(routes, legacy()); rec.Code != 200 {
		t.Fatalf("static key during rollout: %d %s", rec.Code, rec.Body.String())
	}
	// La misma firma enviada a la vez a dos réplicas: solo una gana.
	shared := sign(time.Now())
	codes := make(chan int, 2)
	var wg sync.WaitGroup
	for _, h := range []http.Handler{routes, replica} {
		wg.Add(1)
		go func() {
			defer wg.Done()
			req := httptest.NewRequest("GET", target, nil)
			req.Header = shared.Header.Clone()
			codes <- serve(h, req).Code
		}()
	}
	wg.Wait()
	close(codes)
	accepted := 0
	for code := range codes {
		if code == 200 {
			accepted++
		}
	}
	if accepted != 1 {
		t.Fatalf("concurrent replay accepted %d times", accepted)
	}
}
