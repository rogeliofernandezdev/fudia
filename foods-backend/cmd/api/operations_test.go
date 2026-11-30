package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestOperationsAuthenticationFailsClosed(t *testing.T) {
	for _, configured := range []string{"", "weak", strings.Repeat("a", 32), strings.Repeat("b", 32)} {
		for _, sent := range []string{"", "weak", strings.Repeat("a", 32), strings.Repeat("b", 32)} {
			called := false
			w := httptest.NewRecorder()
			r := httptest.NewRequest("GET", "/internal/operations/metrics", nil)
			r.Header.Set("X-Fudia-Operations-Key", sent)
			operationsAuth(func() string { return configured }, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { called = true; w.WriteHeader(204) })).ServeHTTP(w, r)
			allowed := len(configured) >= 32 && configured == sent
			if called != allowed {
				t.Fatalf("called=%v allowed=%v", called, allowed)
			}
			if !allowed && w.Code != 401 {
				t.Fatalf("status=%d", w.Code)
			}
			if w.Header().Get("Cache-Control") != "no-store" {
				t.Fatal("private response cached")
			}
		}
	}
}
