package http

import (
	"bufio"
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/foods-platform/foods-backend/internal/modules/delivery/application"
	"github.com/foods-platform/foods-backend/internal/platform/realtime"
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
func TestCourierEventsAuthorizeFilterAndStopRevokedLinks(t *testing.T) {
	repo := &liveCourierRepo{}
	hub := realtime.NewHub()
	hub.SetReady(true)
	dispatcher := application.NewDispatcher(nil, nil).WithPanel(repo)
	handler := New(nil, dispatcher).WithLive(realtime.Events{Hub: hub, Coalesce: time.Millisecond, Heartbeat: time.Second, MaxDuration: 2 * time.Second})
	mux := http.NewServeMux()
	mux.HandleFunc("GET /courier/{token}", handler.CourierEvents)
	server := httptest.NewServer(mux)
	defer server.Close()
	invalid, err := http.Get(server.URL + "/courier/" + strings.Repeat("b", 32))
	if err != nil {
		t.Fatal(err)
	}
	invalid.Body.Close()
	if invalid.StatusCode != 404 {
		t.Fatalf("foreign link accepted: %d", invalid.StatusCode)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	request, _ := http.NewRequestWithContext(ctx, "GET", server.URL+"/courier/"+strings.Repeat("a", 32), nil)
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	scanner := bufio.NewScanner(response.Body)
	var lines []string
	for scanner.Scan() {
		line := scanner.Text()
		lines = append(lines, line)
		switch line {
		case "event: ready":
			hub.Publish(realtime.Change{OrganizationID: "other", LocationID: "loc", Topic: "courier.assignment"})
			hub.Publish(realtime.Change{OrganizationID: "org", LocationID: "loc", Topic: "courier.other-assignment"})
			hub.Publish(realtime.Change{OrganizationID: "org", LocationID: "loc", Topic: "courier.assignment"})
		case "event: change":
			repo.revoked.Store(true)
			hub.Publish(realtime.Change{OrganizationID: "org", LocationID: "loc", Topic: "courier.assignment"})
		}
	}
	if err = scanner.Err(); err != nil && !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
	text := strings.Join(lines, "\n")
	if strings.Count(text, "event: change") != 1 || !strings.Contains(text, "event: expired") {
		t.Fatalf("unexpected stream: %s", text)
	}
	if strings.Contains(text, "assignment") || strings.Contains(text, "topics") {
		t.Fatalf("private identifiers leaked: %s", text)
	}
}
