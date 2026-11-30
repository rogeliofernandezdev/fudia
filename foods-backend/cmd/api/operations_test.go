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

// El reencolado exige la clave operativa y rechaza comprobantes antes de
// tocar la base: su reintento es la acción existente por documento.
func TestOperationsRequeueRequiresKeyAndExcludesFiscal(t *testing.T) {
	key := strings.Repeat("k", 32)
	mux := http.NewServeMux()
	registerOperationsRepair(mux, nil, func() string { return key })
	call := func(sent, body string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "/internal/operations/reconciliation/requeue", strings.NewReader(body))
		r.Header.Set("X-Fudia-Operations-Key", sent)
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, r)
		return w
	}
	if w := call("", `{"kind":"mailing"}`); w.Code != 401 {
		t.Fatalf("missing key: %d", w.Code)
	}
	if w := call(key, `{"kind":"mailing","extra":1}`); w.Code != 400 || !strings.Contains(w.Body.String(), "invalid_json") {
		t.Fatalf("unknown field: %d %s", w.Code, w.Body.String())
	}
	if w := call(key, `{"kind":"fiscal_document","dryRun":false,"operator":"oncall"}`); w.Code != 400 || !strings.Contains(w.Body.String(), "fiscal_requires_document_retry") {
		t.Fatalf("fiscal requeue: %d %s", w.Code, w.Body.String())
	}
	if w := call(key, `{"kind":"mailing","dryRun":false}`); w.Code != 400 || !strings.Contains(w.Body.String(), "operator_required") {
		t.Fatalf("operator required: %d %s", w.Code, w.Body.String())
	}
}
