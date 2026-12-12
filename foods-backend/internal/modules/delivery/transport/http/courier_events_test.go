package http

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/foods-platform/foods-backend/internal/modules/delivery/application"
	"github.com/foods-platform/foods-backend/internal/platform/realtime"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

type liveCourierRepo struct {
	application.PanelRepository
	revoked atomic.Bool
}

func (r *liveCourierRepo) CourierLiveScope(_ context.Context, token string) (application.CourierLiveScope, error) {
	if token != strings.Repeat("a", 32) || r.revoked.Load() {
		return application.CourierLiveScope{}, application.ErrNotFound
	}
	return application.CourierLiveScope{OrganizationID: "org", LocationID: "loc", DispatchID: "assignment"}, nil
}
func TestCourierEventsAuthorizesEveryFirestoreBootstrap(t *testing.T) {
	repo := &liveCourierRepo{}
	dispatcher := application.NewDispatcher(nil, nil).WithPanel(repo)
	calls := 0
	handler := New(nil, dispatcher).WithLive(realtime.Events{PublicBootstrap: func(w http.ResponseWriter, r *http.Request, s requestscope.Scope, topics []string) {
		calls++
		if s.OrganizationID != "org" || s.LocationID != "loc" || len(topics) != 1 || topics[0] != "courier.assignment" {
			t.Fatal("foreign scope")
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte("{}"))
	}})
	mux := http.NewServeMux()
	mux.HandleFunc("GET /courier/{token}", handler.CourierEvents)
	request := func(token string) int {
		out := httptest.NewRecorder()
		mux.ServeHTTP(out, httptest.NewRequest("GET", "/courier/"+token, nil))
		return out.Code
	}
	if request(strings.Repeat("b", 32)) != 404 || calls != 0 {
		t.Fatal("foreign link reached bootstrap")
	}
	if request(strings.Repeat("a", 32)) != 200 || calls != 1 {
		t.Fatal("valid bootstrap unavailable")
	}
	repo.revoked.Store(true)
	if request(strings.Repeat("a", 32)) != 404 || calls != 1 {
		t.Fatal("revoked link reached bootstrap")
	}
}
