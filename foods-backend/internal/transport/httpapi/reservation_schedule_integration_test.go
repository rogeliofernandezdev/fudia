package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
)

func TestReservationAvailabilityMatchesWritesForWholeInterval(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	other := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()
	start := time.Now().UTC().Truncate(24 * time.Hour).Add(48*time.Hour + 13*time.Hour) // 08:00 Lima
	var tableID, reservationID string
	if err := pool.QueryRow(ctx, `INSERT INTO tables(organization_id,location_id,name,seats,qr_token) VALUES($1,$2,'Mesa del horario',4,md5(random()::text)) RETURNING id`, s.OrganizationID, s.LocationID).Scan(&tableID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO reservations(organization_id,location_id,table_id,customer_name,starts_at,guests,duration_minutes,tolerance_minutes,status) VALUES($1,$2,$3,'Primera reserva',$4,2,60,120,'confirmed') RETURNING id`, s.OrganizationID, s.LocationID, tableID, start).Scan(&reservationID); err != nil {
		t.Fatal(err)
	}
	availability := func(s scope, at time.Time, duration, guests int, exclude string) (bool, int) {
		t.Helper()
		q := url.Values{"startsAt": {at.Format(time.RFC3339)}, "durationMinutes": {fmt.Sprint(duration)}, "guests": {fmt.Sprint(guests)}, "excludeId": {exclude}}
		req := httptest.NewRequest("GET", "/v1/admin/reservations/availability?"+q.Encode(), nil)
		req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, s))
		rec := httptest.NewRecorder()
		api.reservationAvailability(rec, req)
		var out struct {
			Items []struct {
				ID        string
				Available bool
			}
		}
		if rec.Code != 200 || json.Unmarshal(rec.Body.Bytes(), &out) != nil {
			t.Fatalf("availability: %d %s", rec.Code, rec.Body.String())
		}
		for _, item := range out.Items {
			if item.ID == tableID {
				return item.Available, len(out.Items)
			}
		}
		return false, len(out.Items)
	}
	for _, tc := range []struct {
		name      string
		offset    time.Duration
		duration  int
		available bool
	}{
		{"ends at 08:00", -time.Hour, 60, true},
		{"starts earlier and crosses 08:00", -30 * time.Minute, 60, false},
		{"08:30 inside 08:00 to 09:00", 30 * time.Minute, 15, false},
		{"covers the whole booking", -time.Hour, 180, false},
		{"09:00 contiguous, tolerance does not extend duration", time.Hour, 60, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			at := start.Add(tc.offset)
			if available, _ := availability(s, at, tc.duration, 2, ""); available != tc.available {
				t.Fatalf("available=%t want=%t", available, tc.available)
			}
			body := fmt.Sprintf(`{"customerName":"Segunda reserva","startsAt":%q,"guests":2,"durationMinutes":%d,"tableId":%q}`, at.Format(time.RFC3339), tc.duration, tableID)
			req := httptest.NewRequest("POST", "/v1/admin/reservations", strings.NewReader(body))
			req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, s))
			rec := httptest.NewRecorder()
			api.createReservation(rec, req)
			if tc.available {
				if rec.Code != 201 {
					t.Fatalf("create: %d %s", rec.Code, rec.Body.String())
				}
				var created reservationView
				_ = json.Unmarshal(rec.Body.Bytes(), &created)
				if _, err := pool.Exec(ctx, `DELETE FROM reservations WHERE id=$1`, created.ID); err != nil {
					t.Fatal(err)
				}
			} else if rec.Code != 409 || !strings.Contains(rec.Body.String(), "reservation_conflict") {
				t.Fatalf("overlap accepted: %d %s", rec.Code, rec.Body.String())
			}
		})
	}
	if available, _ := availability(s, start, 60, 2, reservationID); !available {
		t.Fatal("editing conflicts with itself")
	}
	if available, _ := availability(s, start.Add(time.Hour), 60, 5, ""); available {
		t.Fatal("capacity ignored")
	}
	if _, count := availability(other, start, 60, 2, ""); count != 0 {
		t.Fatal("cross-tenant table exposed")
	}
	for _, status := range []string{"pending", "confirmed", "seated", "cancelled", "no_show", "attended"} {
		if _, err := pool.Exec(ctx, `UPDATE reservations SET status=$2 WHERE id=$1`, reservationID, status); err != nil {
			t.Fatal(err)
		}
		want := status == "cancelled" || status == "no_show" || status == "attended"
		if available, _ := availability(s, start.Add(30*time.Minute), 60, 2, ""); available != want {
			t.Fatalf("status=%s available=%t", status, available)
		}
		if available, _ := availability(s, start.Add(time.Hour), 60, 2, ""); !available {
			t.Fatalf("status=%s must allow a booking at the scheduled end", status)
		}
	}
	// No 100-table pagination cap and no query per table.
	if _, err := pool.Exec(ctx, `INSERT INTO tables(organization_id,location_id,name,seats,qr_token) SELECT $1,$2,'Mesa '||n,4,md5(random()::text) FROM generate_series(1,105) n`, s.OrganizationID, s.LocationID); err != nil {
		t.Fatal(err)
	}
	if _, count := availability(s, start, 60, 2, ""); count != 106 {
		t.Fatalf("truncated tables: %d", count)
	}
}

func TestReservationAllowsExpiredSeatedScheduleAndBlocksWalkInAccounts(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()
	var tableID string
	if err := pool.QueryRow(ctx, `INSERT INTO tables(organization_id,location_id,name,seats,qr_token) VALUES($1,$2,'Mesa ocupada',4,md5(random()::text)) RETURNING id`, s.OrganizationID, s.LocationID).Scan(&tableID); err != nil {
		t.Fatal(err)
	}
	// The scheduled interval ended, but the guests are still seated.
	if _, err := pool.Exec(ctx, `INSERT INTO reservations(organization_id,location_id,table_id,customer_name,starts_at,guests,duration_minutes,status) VALUES($1,$2,$3,'En atención',now()-interval '3 hours',2,60,'seated')`, s.OrganizationID, s.LocationID, tableID); err != nil {
		t.Fatal(err)
	}
	// An open account linked to that reservation must not add another two hours.
	if _, err := pool.Exec(ctx, `WITH created AS (
 INSERT INTO orders(organization_id,location_id,table_id,channel,status)
 VALUES($1,$2,$3,'salon','entregado') RETURNING id)
 UPDATE reservations SET order_id=(SELECT id FROM created)
 WHERE organization_id=$1 AND location_id=$2 AND table_id=$3`, s.OrganizationID, s.LocationID, tableID); err != nil {
		t.Fatal(err)
	}
	for _, offset := range []time.Duration{5 * time.Minute, 24 * time.Hour} {
		at := time.Now().Add(offset)
		q := url.Values{"startsAt": {at.UTC().Format(time.RFC3339)}, "durationMinutes": {"60"}, "guests": {"2"}}
		req := httptest.NewRequest("GET", "/v1/admin/reservations/availability?"+q.Encode(), nil)
		req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, s))
		rec := httptest.NewRecorder()
		api.reservationAvailability(rec, req)
		if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"available":true`) {
			t.Fatalf("offset=%v: %d %s", offset, rec.Code, rec.Body.String())
		}
		body := fmt.Sprintf(`{"customerName":"Reserva","startsAt":%q,"guests":2,"durationMinutes":60,"tableId":%q}`, at.UTC().Format(time.RFC3339), tableID)
		req = httptest.NewRequest("POST", "/v1/admin/reservations", strings.NewReader(body))
		req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, s))
		rec = httptest.NewRecorder()
		api.createReservation(rec, req)
		if rec.Code != 201 {
			t.Fatalf("create offset=%v: %d %s", offset, rec.Code, rec.Body.String())
		}
	}
	// A separate walk-in on this table keeps its own two-hour window even if
	// an older seated reservation is still recorded for the same table.
	if _, err := pool.Exec(ctx, `UPDATE orders SET completed_at=now(),bill_closed_at=now()
 WHERE organization_id=$1 AND location_id=$2 AND table_id=$3`, s.OrganizationID, s.LocationID, tableID); err != nil {
		t.Fatal(err)
	}
	var walkInID string
	if err := pool.QueryRow(ctx, `INSERT INTO orders(organization_id,location_id,table_id,channel,status)
 VALUES($1,$2,$3,'salon','confirmado') RETURNING id`, s.OrganizationID, s.LocationID, tableID).Scan(&walkInID); err != nil {
		t.Fatal(err)
	}
	q := url.Values{"startsAt": {time.Now().Add(5 * time.Minute).UTC().Format(time.RFC3339)}, "durationMinutes": {"60"}, "guests": {"2"}}
	req := httptest.NewRequest("GET", "/v1/admin/reservations/availability?"+q.Encode(), nil)
	req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, s))
	rec := httptest.NewRecorder()
	api.reservationAvailability(rec, req)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"available":false`) {
		t.Fatalf("a separate walk-in must keep its two-hour window: %d %s", rec.Code, rec.Body.String())
	}
	if _, err := pool.Exec(ctx, `DELETE FROM reservations WHERE organization_id=$1 AND location_id=$2`, s.OrganizationID, s.LocationID); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `DELETE FROM orders WHERE organization_id=$1 AND location_id=$2`, s.OrganizationID, s.LocationID); err != nil {
		t.Fatal(err)
	}
	var orderID string
	if err := pool.QueryRow(ctx, `INSERT INTO orders(organization_id,location_id,table_id,channel,status) VALUES($1,$2,$3,'salon','entregado') RETURNING id`, s.OrganizationID, s.LocationID, tableID).Scan(&orderID); err != nil {
		t.Fatal(err)
	}
	// Delivered food does not release an account that is still open.
	for _, closed := range []bool{false, true} {
		if closed {
			if _, err := pool.Exec(ctx, `UPDATE orders SET completed_at=now(),bill_closed_at=now() WHERE id=$1`, orderID); err != nil {
				t.Fatal(err)
			}
		}
		q := url.Values{"startsAt": {time.Now().Add(5 * time.Minute).UTC().Format(time.RFC3339)}, "durationMinutes": {"60"}, "guests": {"2"}}
		req := httptest.NewRequest("GET", "/v1/admin/reservations/availability?"+q.Encode(), nil)
		req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, s))
		rec := httptest.NewRecorder()
		api.reservationAvailability(rec, req)
		if rec.Code != 200 || !strings.Contains(rec.Body.String(), fmt.Sprintf(`"available":%t`, closed)) {
			t.Fatalf("closed=%t: %d %s", closed, rec.Code, rec.Body.String())
		}
	}
}

func TestReservationBlocksActiveOrderForTwoHoursAndReleasesWhenClosed(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()
	var tableID string
	if err := pool.QueryRow(ctx, `INSERT INTO tables(organization_id,location_id,name,seats,qr_token) VALUES($1,$2,'Mesa 8',4,md5(random()::text)) RETURNING id`, s.OrganizationID, s.LocationID).Scan(&tableID); err != nil {
		t.Fatal(err)
	}
	var orderID string
	var createdAt time.Time
	if err := pool.QueryRow(ctx, `INSERT INTO orders(organization_id,location_id,table_id,channel,status) VALUES($1,$2,$3,'salon','preparando') RETURNING id,created_at`, s.OrganizationID, s.LocationID, tableID).Scan(&orderID, &createdAt); err != nil {
		t.Fatal(err)
	}
	check := func(at time.Time) (bool, int) {
		t.Helper()
		q := url.Values{"startsAt": {at.UTC().Format(time.RFC3339)}, "durationMinutes": {"60"}, "guests": {"2"}}
		req := httptest.NewRequest("GET", "/v1/admin/reservations/availability?"+q.Encode(), nil)
		req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, s))
		rec := httptest.NewRecorder()
		api.reservationAvailability(rec, req)
		if rec.Code != 200 {
			t.Fatalf("availability: %d %s", rec.Code, rec.Body.String())
		}
		avail := strings.Contains(rec.Body.String(), `"available":true`)
		body := fmt.Sprintf(`{"customerName":"Ana","startsAt":%q,"guests":2,"durationMinutes":60,"tableId":%q}`, at.UTC().Format(time.RFC3339), tableID)
		createReq := httptest.NewRequest("POST", "/v1/admin/reservations", strings.NewReader(body))
		createReq = createReq.WithContext(context.WithValue(createReq.Context(), scopeKey{}, s))
		createRec := httptest.NewRecorder()
		api.createReservation(createRec, createReq)
		if createRec.Code == 201 {
			var created reservationView
			_ = json.Unmarshal(createRec.Body.Bytes(), &created)
			_, _ = pool.Exec(ctx, `DELETE FROM reservations WHERE id=$1`, created.ID)
		}
		return avail, createRec.Code
	}
	base := createdAt.Truncate(time.Minute)
	// Inside the 2-hour occupation window: blocked in both availability and POST.
	for _, offset := range []time.Duration{10 * time.Minute, 90 * time.Minute, 119 * time.Minute} {
		if avail, code := check(base.Add(offset)); avail || code != 409 {
			t.Fatalf("offset=%v must be blocked: available=%t code=%d", offset, avail, code)
		}
	}
	// Exactly 2 hours after order creation: contiguous slot is allowed.
	if avail, code := check(base.Add(2 * time.Hour)); !avail || code != 201 {
		t.Fatalf("at +2h must be available: available=%t code=%d", avail, code)
	}
	// Released early: table becomes immediately reservable again.
	if _, err := pool.Exec(ctx, `UPDATE orders SET status='entregado',completed_at=now(),bill_closed_at=now() WHERE id=$1`, orderID); err != nil {
		t.Fatal(err)
	}
	if avail, code := check(base.Add(15 * time.Minute)); !avail || code != 201 {
		t.Fatalf("released table must be available: available=%t code=%d", avail, code)
	}
	// A walk-in order still open past its 2-hour estimate no longer blocks
	// bookings from the current time onwards.
	var staleOrderID string
	if err := pool.QueryRow(ctx, `INSERT INTO orders(organization_id,location_id,table_id,channel,status,created_at) VALUES($1,$2,$3,'salon','confirmado',now()-interval '8 hours') RETURNING id`, s.OrganizationID, s.LocationID, tableID).Scan(&staleOrderID); err != nil {
		t.Fatal(err)
	}
	nowBase := time.Now().UTC().Truncate(time.Minute)
	if avail, code := check(nowBase.Add(5 * time.Minute)); !avail || code != 201 {
		t.Fatalf("walk-in order past 2h must allow booking from now onwards: available=%t code=%d", avail, code)
	}
	if avail, code := check(nowBase.Add(3 * time.Hour)); !avail || code != 201 {
		t.Fatalf("walk-in order past 2h must allow future booking: available=%t code=%d", avail, code)
	}
	if _, err := pool.Exec(ctx, `UPDATE orders SET status='entregado',completed_at=now(),bill_closed_at=now() WHERE id=$1`, staleOrderID); err != nil {
		t.Fatal(err)
	}
}
