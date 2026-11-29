package realtime

import (
	"bufio"
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

// The stream sends a named «ping» the browser can watch, groups changes that
// arrive together and never relays another location's changes.
func TestEventsSendsNamedHeartbeatAndCoalescedChanges(t *testing.T) {
	hub := NewHub()
	hub.SetReady(true)
	events := Events{Hub: hub, Coalesce: 20 * time.Millisecond, Heartbeat: 30 * time.Millisecond, MaxDuration: 400 * time.Millisecond}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		scope := requestscope.Scope{OrganizationID: "org", LocationID: "loc"}
		events.Serve(w, r.WithContext(requestscope.With(r.Context(), scope)))
	}))
	defer server.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	request, _ := http.NewRequestWithContext(ctx, http.MethodGet, server.URL, nil)
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	if got := response.Header.Get("Content-Type"); got != "text/event-stream" {
		t.Fatalf("content type %q", got)
	}
	lines := bufio.NewScanner(response.Body)
	var seen []string
	published := false
	sawPing := false
	for lines.Scan() {
		line := lines.Text()
		seen = append(seen, line)
		if line == "event: ready" && !published {
			published = true
			for hub.Subscribers() == 0 {
				time.Sleep(time.Millisecond)
			}
			hub.Publish(Change{OrganizationID: "org", LocationID: "other", Topic: "cash"})
			hub.Publish(Change{OrganizationID: "org", LocationID: "loc", Topic: "orders"})
			hub.Publish(Change{OrganizationID: "org", LocationID: "", Topic: "access"})
		}
		if line == "event: ping" {
			sawPing = true
		}
		if strings.HasPrefix(line, ": ") {
			t.Fatalf("heartbeat must be a named event, got comment %q", line)
		}
	}
	text := strings.Join(seen, "\n")
	if !sawPing {
		t.Fatalf("expected a named ping, got:\n%s", text)
	}
	if !strings.Contains(text, `event: change`+"\n"+`data: {"topics":["access","orders"]}`) {
		t.Fatalf("expected one coalesced change for this location, got:\n%s", text)
	}
	if strings.Contains(text, "cash") {
		t.Fatalf("another location's change leaked:\n%s", text)
	}
}
