package realtime

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

func TestParseChange(t *testing.T) {
	c, ok := ParseChange("org:loc:orders")
	if !ok || c != (Change{OrganizationID: "org", LocationID: "loc", Topic: "orders"}) {
		t.Fatalf("unexpected change %#v %v", c, ok)
	}
	if c, ok = ParseChange("org::catalog"); !ok || c.LocationID != "" || c.Topic != "catalog" {
		t.Fatalf("company-wide change must parse, got %#v", c)
	}
	for _, bad := range []string{"", "org:loc", ":loc:orders", "org:loc:", "a:b:c:d"} {
		if _, ok := ParseChange(bad); ok {
			t.Fatalf("%q must be rejected", bad)
		}
	}
}

func TestHubDeliversOnlyToItsCompanyAndLocation(t *testing.T) {
	hub := NewHub()
	hub.SetReady(true)
	mine, cancelMine := hub.Subscribe("org", "loc")
	defer cancelMine()
	other, cancelOther := hub.Subscribe("org", "other")
	defer cancelOther()
	foreign, cancelForeign := hub.Subscribe("org-b", "loc")
	defer cancelForeign()

	hub.Publish(Change{OrganizationID: "org", LocationID: "loc", Topic: "orders"})
	hub.Publish(Change{OrganizationID: "org", Topic: "catalog"})
	if got := []string{<-mine, <-mine}; got[0] != "orders" || got[1] != "catalog" {
		t.Fatalf("unexpected topics %v", got)
	}
	if got := <-other; got != "catalog" {
		t.Fatalf("company-wide change must reach every location, got %q", got)
	}
	select {
	case topic := <-other:
		t.Fatalf("another location must not receive %q", topic)
	case topic := <-foreign:
		t.Fatalf("another company must not receive %q", topic)
	default:
	}
}

func TestHubClosesSubscriptionsWhenListenerIsLost(t *testing.T) {
	hub := NewHub()
	if _, open := <-mustSubscribe(hub); open {
		t.Fatal("subscribing without a listener must return a closed channel")
	}
	hub.SetReady(true)
	topics, cancel := hub.Subscribe("org", "loc")
	defer cancel()
	hub.SetReady(false)
	if _, open := <-topics; open {
		t.Fatal("losing the listener must close subscriptions")
	}
	if hub.Subscribers() != 0 {
		t.Fatalf("expected no subscribers, got %d", hub.Subscribers())
	}
}

func mustSubscribe(hub *Hub) <-chan string {
	topics, _ := hub.Subscribe("org", "loc")
	return topics
}

func TestEventsRejectsWithoutListener(t *testing.T) {
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, Path, nil)
	request = request.WithContext(requestscope.With(request.Context(), requestscope.Scope{OrganizationID: "org", LocationID: "loc"}))
	Events{}.Serve(recorder, request)
	if recorder.Code != 503 || !strings.Contains(recorder.Body.String(), "live_unavailable") {
		t.Fatalf("expected 503 live_unavailable, got %d %s", recorder.Code, recorder.Body.String())
	}
}
