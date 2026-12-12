package realtime

import (
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestEventsOnlyUsesAuthorizedBootstrap(t *testing.T) {
	called := false
	events := Events{Bootstrap: func(w http.ResponseWriter, r *http.Request, s requestscope.Scope) {
		called = true
		if s.UserID != "user" {
			t.Fatal("scope lost")
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte("{}"))
	}}
	request := httptest.NewRequest("GET", Path, nil)
	request.Header.Set("Accept", "text/event-stream")
	request = request.WithContext(requestscope.With(request.Context(), requestscope.Scope{UserID: "user"}))
	out := httptest.NewRecorder()
	events.Serve(out, request)
	if !called || strings.Contains(out.Header().Get("Content-Type"), "event-stream") {
		t.Fatal("bootstrap opened a stream")
	}
}
func TestNoBootstrapCannotFallBackToSSE(t *testing.T) {
	request := httptest.NewRequest("GET", Path, nil)
	request = request.WithContext(requestscope.With(request.Context(), requestscope.Scope{UserID: "user", OrganizationID: "org", LocationID: "loc"}))
	out := httptest.NewRecorder()
	Events{}.Serve(out, request)
	if out.Code != 503 {
		t.Fatalf("status %d", out.Code)
	}
}
