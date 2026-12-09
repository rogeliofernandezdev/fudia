package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	orderdomain "github.com/foods-platform/foods-backend/internal/modules/orders/domain"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

func reservationSeatCall(s scope, api *integrationAPI, id, tableID string) *httptest.ResponseRecorder {
	request := httptest.NewRequest("PATCH", "/", strings.NewReader(fmt.Sprintf(`{"status":"seated","tableId":%q}`, tableID)))
	request.SetPathValue("id", id)
	request = request.WithContext(context.WithValue(request.Context(), scopeKey{}, s))
	response := httptest.NewRecorder()
	api.updateReservationStatus(response, request)
	return response
}

func TestReservationFloorUsesScheduleToleranceAndTerminalStates(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()
	if _, err := pool.Exec(ctx, `UPDATE locations SET reservation_pre_notice_minutes=0 WHERE id=$1`, s.LocationID); err != nil {
		t.Fatal(err)
	}
	var tableID string
	if err := pool.QueryRow(ctx, `INSERT INTO tables(organization_id,location_id,name,seats,qr_token) VALUES($1,$2,'Mesa reserva',4,md5(random()::text)) RETURNING id`, s.OrganizationID, s.LocationID).Scan(&tableID); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name, status, offset string
		duration, tolerance  int
		reserved             bool
	}{
		{"future", "confirmed", "1 hour", 90, 15, false},
		{"zero tolerance future", "confirmed", "1 hour", 90, 0, false},
		{"pending at start", "pending", "-1 minute", 90, 15, true},
		{"confirmed at start", "confirmed", "-1 minute", 90, 15, true},
		{"arrival tolerance passed before sweep", "confirmed", "-16 minutes", 90, 15, false},
		{"duration passed before tolerance", "confirmed", "-16 minutes", 15, 60, false},
		{"seated past schedule", "seated", "-3 hours", 90, 15, true},
		{"attended before schedule ends", "attended", "-1 minute", 90, 15, false},
		{"cancelled", "cancelled", "-1 minute", 90, 15, false},
		{"no show", "no_show", "-1 minute", 90, 15, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var reservationID string
			if err := pool.QueryRow(ctx, `INSERT INTO reservations(organization_id,location_id,table_id,customer_name,starts_at,guests,status,duration_minutes,tolerance_minutes)
 VALUES($1,$2,$3,'Rosa Reserva',now()+$4::interval,2,$5,$6,$7) RETURNING id`, s.OrganizationID, s.LocationID, tableID, tc.offset, tc.status, tc.duration, tc.tolerance).Scan(&reservationID); err != nil {
				t.Fatal(err)
			}
			defer pool.Exec(ctx, `DELETE FROM reservations WHERE id=$1`, reservationID)
			response := serviceSafetyCall(t, s, "", "", api.getOrdersFloor, 200)
			var floor orderdomain.FloorSnapshot
			if err := json.Unmarshal(response.Body.Bytes(), &floor); err != nil {
				t.Fatal(err)
			}
			if len(floor.Items) != 1 {
				t.Fatalf("floor: %s", response.Body.String())
			}
			observed, err := time.Parse(time.RFC3339Nano, floor.ObservedAt)
			if err != nil {
				t.Fatalf("observedAt: %v", err)
			}
			scheduled := tc.tolerance > 0 && (tc.name == "future" || tc.name == "pending at start" || tc.name == "confirmed at start")
			if (floor.NextChangeAt != "") != scheduled {
				t.Fatalf("nextChangeAt=%q scheduled=%v", floor.NextChangeAt, scheduled)
			}
			if scheduled {
				next, err := time.Parse(time.RFC3339Nano, floor.NextChangeAt)
				if err != nil || !next.After(observed) {
					t.Fatalf("next change: %q observed=%v err=%v", floor.NextChangeAt, observed, err)
				}
				expected := 14 * time.Minute
				if tc.name == "future" {
					expected = time.Hour
				}
				if diff := next.Sub(observed) - expected; diff < -time.Second || diff > time.Second {
					t.Fatalf("next change delay=%v expected=%v", next.Sub(observed), expected)
				}
			}
			item := floor.Items[0]
			if (item.Reservation != nil) != tc.reserved {
				t.Fatalf("reserved=%v want=%v: %s", item.Reservation != nil, tc.reserved, response.Body.String())
			}
			if tc.reserved && (item.Reservation.CustomerName != "Rosa Reserva" || item.Reservation.Status != tc.status) {
				t.Fatalf("reservation details: %#v", item.Reservation)
			}
		})
	}
}

func TestReservationSeatingSerializesTableAssignment(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()
	if _, err := pool.Exec(ctx, `UPDATE locations SET reservation_pre_notice_minutes=0 WHERE id=$1`, s.LocationID); err != nil {
		t.Fatal(err)
	}
	var tableID string
	if err := pool.QueryRow(ctx, `INSERT INTO tables(organization_id,location_id,name,seats,qr_token) VALUES($1,$2,'Mesa única',4,md5(random()::text)) RETURNING id`, s.OrganizationID, s.LocationID).Scan(&tableID); err != nil {
		t.Fatal(err)
	}
	ids := make([]string, 2)
	for i := range ids {
		if err := pool.QueryRow(ctx, `INSERT INTO reservations(organization_id,location_id,customer_name,starts_at,guests,status)
 VALUES($1,$2,$3,now(),2,'confirmed') RETURNING id`, s.OrganizationID, s.LocationID, fmt.Sprintf("Cliente %d", i)).Scan(&ids[i]); err != nil {
			t.Fatal(err)
		}
	}
	var group sync.WaitGroup
	codes := make(chan int, 2)
	for _, id := range ids {
		group.Add(1)
		go func(id string) { defer group.Done(); codes <- reservationSeatCall(s, api, id, tableID).Code }(id)
	}
	group.Wait()
	close(codes)
	counts := map[int]int{}
	for code := range codes {
		counts[code]++
	}
	if counts[204] != 1 || counts[409] != 1 {
		t.Fatalf("exactly one guest may occupy the table: %v", counts)
	}
}

func TestReservationFloorNextChangeIsScopedAndTracksEarlierDuration(t *testing.T) {
	pool := integrationPool(t)
	ctx := context.Background()
	s := seedInventoryScope(t, pool)
	other := seedInventoryScope(t, pool)
	api := New(pool)
	create := func(s scope, name string, offset string, duration, tolerance int) {
		t.Helper()
		var tableID string
		if err := pool.QueryRow(ctx, `INSERT INTO tables(organization_id,location_id,name,seats,qr_token) VALUES($1,$2,$3,4,md5(random()::text)) RETURNING id`, s.OrganizationID, s.LocationID, name).Scan(&tableID); err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, `INSERT INTO reservations(organization_id,location_id,table_id,customer_name,starts_at,guests,status,duration_minutes,tolerance_minutes) VALUES($1,$2,$3,'Rosa',now()+$4::interval,2,'confirmed',$5,$6)`, s.OrganizationID, s.LocationID, tableID, offset, duration, tolerance); err != nil {
			t.Fatal(err)
		}
	}
	create(other, "Otra empresa", "1 second", 90, 15)
	response := serviceSafetyCall(t, s, "", "", api.getOrdersFloor, 200)
	var floor orderdomain.FloorSnapshot
	if err := json.Unmarshal(response.Body.Bytes(), &floor); err != nil {
		t.Fatal(err)
	}
	if len(floor.Items) != 0 || floor.NextChangeAt != "" || floor.ObservedAt == "" {
		t.Fatalf("empty scoped floor: %s", response.Body.String())
	}
	create(s, "8", "-1 minute", 15, 60)
	create(s, "9", "1 hour", 90, 15)
	response = serviceSafetyCall(t, s, "", "", api.getOrdersFloor, 200)
	if err := json.Unmarshal(response.Body.Bytes(), &floor); err != nil {
		t.Fatal(err)
	}
	observed, _ := time.Parse(time.RFC3339Nano, floor.ObservedAt)
	next, err := time.Parse(time.RFC3339Nano, floor.NextChangeAt)
	if err != nil || next.Sub(observed) < 13*time.Minute+59*time.Second || next.Sub(observed) > 14*time.Minute {
		t.Fatalf("duration ends before tolerance: %s", response.Body.String())
	}
}

func TestReservationFloorPreNoticeWindowAndNextChange(t *testing.T) {
	pool := integrationPool(t)
	ctx := context.Background()
	s := seedInventoryScope(t, pool)
	api := New(pool)
	if _, err := pool.Exec(ctx, `UPDATE locations SET reservation_pre_notice_minutes=30 WHERE id=$1`, s.LocationID); err != nil {
		t.Fatal(err)
	}
	var tableID string
	if err := pool.QueryRow(ctx, `INSERT INTO tables(organization_id,location_id,name,seats,qr_token) VALUES($1,$2,'Mesa preaviso',4,md5(random()::text)) RETURNING id`, s.OrganizationID, s.LocationID).Scan(&tableID); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name, offset                string
		wantUpcoming, wantReserved  bool
		wantNextDelay               time.Duration
	}{
		{"before pre-notice window", "50 minutes", false, false, 20 * time.Minute},
		{"inside pre-notice window", "20 minutes", true, false, 20 * time.Minute},
		{"after start enters tolerance", "-1 minute", false, true, 14 * time.Minute},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var reservationID string
			if err := pool.QueryRow(ctx, `INSERT INTO reservations(organization_id,location_id,table_id,customer_name,starts_at,guests,status,duration_minutes,tolerance_minutes)
 VALUES($1,$2,$3,'Rosa Preaviso',now()+$4::interval,2,'confirmed',90,15) RETURNING id`, s.OrganizationID, s.LocationID, tableID, tc.offset).Scan(&reservationID); err != nil {
				t.Fatal(err)
			}
			defer pool.Exec(ctx, `DELETE FROM reservations WHERE id=$1`, reservationID)
			response := serviceSafetyCall(t, s, "", "", api.getOrdersFloor, 200)
			var floor orderdomain.FloorSnapshot
			if err := json.Unmarshal(response.Body.Bytes(), &floor); err != nil {
				t.Fatal(err)
			}
			item := floor.Items[0]
			if (item.UpcomingReservation != nil) != tc.wantUpcoming || (item.Reservation != nil) != tc.wantReserved {
				t.Fatalf("upcoming=%v (want %v) reserved=%v (want %v): %s", item.UpcomingReservation != nil, tc.wantUpcoming, item.Reservation != nil, tc.wantReserved, response.Body.String())
			}
			observed, err := time.Parse(time.RFC3339Nano, floor.ObservedAt)
			if err != nil {
				t.Fatal(err)
			}
			next, err := time.Parse(time.RFC3339Nano, floor.NextChangeAt)
			if err != nil {
				t.Fatalf("nextChangeAt=%q err=%v", floor.NextChangeAt, err)
			}
			if diff := next.Sub(observed) - tc.wantNextDelay; diff < -2*time.Second || diff > 2*time.Second {
				t.Fatalf("next delay=%v want=%v", next.Sub(observed), tc.wantNextDelay)
			}
		})
	}
}
