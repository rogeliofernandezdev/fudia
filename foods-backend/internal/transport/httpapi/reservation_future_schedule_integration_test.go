package httpapi

import (
	"context"
	"fmt"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
)

func TestReservationAvailabilityAndCreationRejectPastTimes(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	for _, offset := range []time.Duration{-24 * time.Hour, -time.Minute, -time.Second, 5 * time.Minute} {
		at := time.Now().Add(offset).UTC().Format(time.RFC3339)
		q := url.Values{"startsAt": {at}, "durationMinutes": {"60"}, "guests": {"2"}}
		req := httptest.NewRequest("GET", "/v1/admin/reservations/availability?"+q.Encode(), nil)
		req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, s))
		rec := httptest.NewRecorder()
		api.reservationAvailability(rec, req)
		want := 200
		if offset < 0 {
			want = 400
		}
		if rec.Code != want || (offset < 0 && !strings.Contains(rec.Body.String(), "invalid_reservation_schedule")) {
			t.Fatalf("availability offset=%v: %d %s", offset, rec.Code, rec.Body.String())
		}
		body := fmt.Sprintf(`{"customerName":"Horario de prueba","startsAt":%q,"guests":2,"durationMinutes":60}`, at)
		req = httptest.NewRequest("POST", "/v1/admin/reservations", strings.NewReader(body))
		req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, s))
		rec = httptest.NewRecorder()
		api.createReservation(rec, req)
		want = 201
		if offset < 0 {
			want = 400
		}
		if rec.Code != want {
			t.Fatalf("create offset=%v: %d %s", offset, rec.Code, rec.Body.String())
		}
	}
	var count int
	if err := pool.QueryRow(context.Background(), `SELECT count(*) FROM reservations WHERE organization_id=$1 AND location_id=$2`, s.OrganizationID, s.LocationID).Scan(&count); err != nil || count != 1 {
		t.Fatalf("only the future reservation may be persisted: count=%d err=%v", count, err)
	}
}
