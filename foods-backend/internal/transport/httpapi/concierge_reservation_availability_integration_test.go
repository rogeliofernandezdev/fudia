package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	servicecontracts "github.com/foods-platform/foods-backend/internal/modules/service/contracts"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
)

type onlineReservationFixture struct {
	api   *integrationAPI
	s     scope
	token string
	t     *testing.T
}

func newOnlineReservationFixture(t *testing.T) onlineReservationFixture {
	t.Helper()
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	t.Setenv("FUDIA_CONCIERGE_API_KEY", "online-reservation-key")
	t.Setenv("FUDIA_CONCIERGE_LEGACY_AUTH", "true")
	if _, err := pool.Exec(context.Background(), `INSERT INTO organization_modules(organization_id,module_key,active) VALUES($1,'reservas',true),($1,'whatsapp_bot',true) ON CONFLICT(organization_id,module_key) DO UPDATE SET active=true`, s.OrganizationID); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(context.Background(), `UPDATE locations SET timezone='UTC' WHERE id=$1`, s.LocationID); err != nil {
		t.Fatal(err)
	}
	var token string
	if err := pool.QueryRow(context.Background(), `INSERT INTO tables(organization_id,location_id,name,seats,qr_enabled,qr_token) VALUES($1,$2,'Mesa principal',4,true,replace(gen_random_uuid()::text,'-','')) RETURNING qr_token`, s.OrganizationID, s.LocationID).Scan(&token); err != nil {
		t.Fatal(err)
	}
	return onlineReservationFixture{New(pool), s, token, t}
}
func (f onlineReservationFixture) call(path string, in any) *httptest.ResponseRecorder {
	data, _ := json.Marshal(in)
	method := "POST"
	if path == "reservation-options" {
		method = "GET"
	}
	r := httptest.NewRequest(method, "/v1/integrations/concierge/"+f.token+"/"+path, bytes.NewReader(data))
	r.Header.Set("X-Fudia-Concierge-Key", "online-reservation-key")
	w := httptest.NewRecorder()
	f.api.Routes().ServeHTTP(w, r)
	return w
}
func (f onlineReservationFixture) input(key string, automatic bool) servicecontracts.ReservationRequest {
	next := time.Now().Add(48 * time.Hour)
	return servicecontracts.ReservationRequest{ConversationID: "web-availability", RequestID: key, CustomerName: "María Huamán", CustomerPhone: "51987654321", Date: next.Format("2006-01-02"), Time: "19:30", Guests: 4, ExpectedDepositAmount: "0.00", ExpectedToleranceMinutes: 15, ExpectedAutoConfirm: &automatic}
}
func (f onlineReservationFixture) available(in servicecontracts.ReservationRequest) bool {
	f.t.Helper()
	w := f.call("reservation-availability", servicecontracts.ReservationSlot{Date: in.Date, Time: in.Time, Guests: in.Guests})
	var out servicecontracts.ReservationAvailability
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &out) != nil {
		f.t.Fatalf("availability: %d %s", w.Code, w.Body.String())
	}
	return out.Available
}

func TestConciergeSharesManualReservationDurationConflicts(t *testing.T) {
	f := newOnlineReservationFixture(t)
	in := f.input("manual-duration-conflict", false)
	start, err := time.Parse(time.RFC3339, in.Date+"T08:00:00Z")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.api.db.Exec(context.Background(), `INSERT INTO reservations(organization_id,location_id,table_id,customer_name,starts_at,guests,duration_minutes,status)
	 SELECT $1,$2,id,'Reserva manual',$4,2,60,'confirmed' FROM tables WHERE qr_token=$3`, f.s.OrganizationID, f.s.LocationID, f.token, start); err != nil {
		t.Fatal(err)
	}
	in.Time = "08:30"
	if f.available(in) {
		t.Fatal("chatbot offered a table inside the manual 08:00–09:00 reservation")
	}
	if w := f.call("reservations", in); w.Code != 409 {
		t.Fatalf("chatbot write bypassed conflict: %d %s", w.Code, w.Body.String())
	}
	in.Time = "09:00"
	in.RequestID = "manual-duration-adjacent"
	if !f.available(in) {
		t.Fatal("chatbot rejected contiguous 09:00 slot")
	}
	if w := f.call("reservations", in); w.Code != 200 {
		t.Fatalf("chatbot contiguous booking: %d %s", w.Code, w.Body.String())
	}
}

func TestConciergeAllowsBookingAfterSeatedReservationEndsWithOpenAccount(t *testing.T) {
	f := newOnlineReservationFixture(t)
	ctx := context.Background()
	if _, err := f.api.db.Exec(ctx, `WITH active_order AS (
 INSERT INTO orders(organization_id,location_id,table_id,channel,status)
 SELECT $1,$2,id,'salon','entregado' FROM tables WHERE qr_token=$3 RETURNING id,table_id)
 INSERT INTO reservations(organization_id,location_id,table_id,order_id,customer_name,starts_at,guests,duration_minutes,status)
 SELECT $1,$2,table_id,id,'Reserva anterior',now()-interval '65 minutes',2,60,'seated' FROM active_order`, f.s.OrganizationID, f.s.LocationID, f.token); err != nil {
		t.Fatal(err)
	}
	in := f.input("expired-seated-open-account", false)
	start := time.Now().UTC().Add(10 * time.Minute)
	in.Date, in.Time = start.Format("2006-01-02"), start.Format("15:04")
	if !f.available(in) {
		t.Fatal("expired reservation with an open account must allow another booking")
	}
	if w := f.call("reservations", in); w.Code != 200 {
		t.Fatalf("booking after reserved duration: %d %s", w.Code, w.Body.String())
	}
	var status string
	var completed bool
	if err := f.api.db.QueryRow(ctx, `SELECT r.status,o.completed_at IS NOT NULL FROM reservations r
 JOIN orders o ON o.id=r.order_id AND o.organization_id=r.organization_id
 WHERE r.organization_id=$1 AND r.location_id=$2`, f.s.OrganizationID, f.s.LocationID).Scan(&status, &completed); err != nil || status != "seated" || completed {
		t.Fatalf("booking must preserve the previous attention and account: status=%s completed=%t err=%v", status, completed, err)
	}
}

func TestConciergeReservationAutomaticAndManualPolicies(t *testing.T) {
	f := newOnlineReservationFixture(t)
	ctx := context.Background()
	var automatic bool
	if err := f.api.db.QueryRow(ctx, `SELECT reservation_auto_confirm FROM locations WHERE id=$1`, f.s.LocationID).Scan(&automatic); err != nil || automatic {
		t.Fatalf("default must be manual: %v %v", automatic, err)
	}
	in := f.input("manual", false)
	in.Time = "23:30"
	if !f.available(in) {
		t.Fatal("free slot unavailable")
	}
	w := f.call("reservations", in)
	var receipt servicecontracts.ReservationReceipt
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &receipt) != nil {
		t.Fatalf("manual: %d %s", w.Code, w.Body.String())
	}
	if receipt.Status != "pending" || receipt.TableName != "Mesa principal" || receipt.EndDate == in.Date || receipt.EndTime != "01:00" || receipt.CustomerPhone != in.CustomerPhone || receipt.DurationMinutes != 90 {
		t.Fatalf("complete manual receipt: %+v", receipt)
	}
	if f.available(in) {
		t.Fatal("pending reservation must hold its table")
	}
	if _, err := f.api.db.Exec(ctx, `UPDATE locations SET reservation_auto_confirm=true,reservation_deposit_amount=25 WHERE id=$1`, f.s.LocationID); err != nil {
		t.Fatal(err)
	}
	in = f.input("automatic", true)
	in.Time = "19:00"
	in.ExpectedDepositAmount = "25.00"
	w = f.call("reservations", in)
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &receipt) != nil {
		t.Fatalf("automatic: %d %s", w.Code, w.Body.String())
	}
	if receipt.Status != "confirmed" || receipt.DepositStatus != "pending" || receipt.DepositAmount != "25.00" || receipt.EndTime != "20:30" {
		t.Fatalf("automatic confirmation independent of deposit payment: %+v", receipt)
	}
	if _, err := f.api.db.Exec(ctx, `UPDATE locations SET reservation_auto_confirm=false WHERE id=$1`, f.s.LocationID); err != nil {
		t.Fatal(err)
	}
	replay := f.call("reservations", in)
	if replay.Code != 200 || replay.Body.String() != w.Body.String() {
		t.Fatalf("policy change must not change a completed request: %d %s", replay.Code, replay.Body.String())
	}
	in.RequestID = "stale-policy"
	in.Time = "16:00"
	if w = f.call("reservations", in); w.Code != 409 || !strings.Contains(w.Body.String(), "reservation_policy_changed") {
		t.Fatalf("stale mode: %d %s", w.Code, w.Body.String())
	}
}

func TestConciergeReservationIgnoresSeatCountAndPreservesOverlapAndAdjacentSlots(t *testing.T) {
	f := newOnlineReservationFixture(t)
	in := f.input("one", false)
	in.Guests = 8 // The available table has four seats; the chat records the full group.
	if !f.available(in) {
		t.Fatal("chat reservation must not be limited by configured table seats")
	}
	if w := f.call("reservations", in); w.Code != 200 {
		t.Fatalf("first reservation: %d %s", w.Code, w.Body.String())
	}
	var guests, seats int
	if err := f.api.db.QueryRow(context.Background(), `SELECT r.guests,t.seats FROM reservations r
	 JOIN tables t ON t.id=r.table_id AND t.organization_id=r.organization_id AND t.location_id=r.location_id
	 WHERE r.organization_id=$1 AND r.location_id=$2`, f.s.OrganizationID, f.s.LocationID).Scan(&guests, &seats); err != nil || guests != 8 || seats != 4 {
		t.Fatalf("actual guest count must be preserved without changing table seats: guests=%d seats=%d err=%v", guests, seats, err)
	}
	for _, hour := range []string{"18:30", "19:30", "20:30"} {
		candidate := in
		candidate.Time = hour
		if f.available(candidate) {
			t.Fatalf("overlap accepted: %s", hour)
		}
	}
	adjacent := in
	adjacent.Time = "21:00"
	adjacent.RequestID = "adjacent"
	if !f.available(adjacent) {
		t.Fatal("adjacent half-open interval rejected")
	}
	if w := f.call("reservations", adjacent); w.Code != 200 {
		t.Fatalf("adjacent creation: %d %s", w.Code, w.Body.String())
	}
	if _, err := f.api.db.Exec(context.Background(), `UPDATE reservations SET status='cancelled' WHERE organization_id=$1`, f.s.OrganizationID); err != nil {
		t.Fatal(err)
	}
	if !f.available(in) {
		t.Fatal("cancelled reservation still blocks")
	}
}

func TestConciergeReservationConcurrentDifferentRequestsHaveOneWinner(t *testing.T) {
	f := newOnlineReservationFixture(t)
	if _, err := f.api.db.Exec(context.Background(), `UPDATE locations SET reservation_auto_confirm=true WHERE id=$1`, f.s.LocationID); err != nil {
		t.Fatal(err)
	}
	var results [4]*httptest.ResponseRecorder
	var group sync.WaitGroup
	for i := range results {
		group.Add(1)
		go func(i int) {
			defer group.Done()
			in := f.input(fmt.Sprintf("competitor-%d", i), true)
			in.Guests = []int{2, 5, 8, 100}[i]
			results[i] = f.call("reservations", in)
		}(i)
	}
	group.Wait()
	winners := 0
	for _, w := range results {
		if w.Code == 200 {
			winners++
		} else if w.Code != 409 {
			t.Fatalf("unexpected concurrent result: %d %s", w.Code, w.Body.String())
		}
	}
	if winners != 1 {
		t.Fatalf("one available table must have one winner: %d", winners)
	}
	var count int
	if err := f.api.db.QueryRow(context.Background(), `SELECT count(*) FROM reservations WHERE organization_id=$1 AND status='confirmed'`, f.s.OrganizationID).Scan(&count); err != nil || count != 1 {
		t.Fatalf("stored reservations: %d %v", count, err)
	}
}

func TestConciergeReservationDoesNotPromiseTablesForUnassignedReservations(t *testing.T) {
	f := newOnlineReservationFixture(t)
	in := f.input("new", false)
	if _, err := f.api.db.Exec(context.Background(), `INSERT INTO reservations(organization_id,location_id,customer_name,starts_at,guests,duration_minutes) VALUES($1,$2,'Reserva por asignar',($3||'T'||$4||':00+00:00')::timestamptz,2,90)`, f.s.OrganizationID, f.s.LocationID, in.Date, in.Time); err != nil {
		t.Fatal(err)
	}
	if f.available(in) {
		t.Fatal("unassigned active reservation must be resolved before promising a table")
	}
	if w := f.call("reservations", in); w.Code != 409 {
		t.Fatalf("unassigned conflict: %d %s", w.Code, w.Body.String())
	}
	var count int
	if err := f.api.db.QueryRow(context.Background(), `SELECT count(*) FROM customers WHERE organization_id=$1`, f.s.OrganizationID).Scan(&count); err != nil || count != 0 {
		t.Fatalf("failed availability must not register a customer: %d %v", count, err)
	}
}

func TestLocationReservationAutoConfirmationPersistsAndPreservesOmittedValue(t *testing.T) {
	f := newOnlineReservationFixture(t)
	ctx := context.Background()
	var profileID, code string
	if err := f.api.db.QueryRow(ctx, `SELECT fiscal_profile_id::text,code FROM locations WHERE id=$1`, f.s.LocationID).Scan(&profileID, &code); err != nil {
		t.Fatal(err)
	}
	update := func(value *bool) {
		t.Helper()
		body := map[string]any{"name": "Principal", "code": code, "address": "Av. Perú 100", "timezone": "UTC", "fiscalProfileId": profileID}
		if value != nil {
			body["reservationAutoConfirm"] = *value
		}
		data, _ := json.Marshal(body)
		r := httptest.NewRequest("PATCH", "/", bytes.NewReader(data))
		r.SetPathValue("id", f.s.LocationID)
		r = r.WithContext(context.WithValue(r.Context(), scopeKey{}, f.s))
		w := httptest.NewRecorder()
		f.api.updateLocation(w, r)
		if w.Code != 204 {
			t.Fatalf("save policy: %d %s", w.Code, w.Body.String())
		}
	}
	var enabled = true
	update(&enabled)
	update(nil)
	options := f.call("reservation-options", nil)
	if options.Code != 200 || !strings.Contains(options.Body.String(), `"autoConfirm":true`) {
		t.Fatalf("omitted policy must be preserved: %d %s", options.Code, options.Body.String())
	}
	r := httptest.NewRequest("GET", "/v1/admin/locations", nil)
	r = r.WithContext(context.WithValue(r.Context(), scopeKey{}, f.s))
	w := httptest.NewRecorder()
	f.api.listLocations(w, r)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"reservationAutoConfirm":true`) {
		t.Fatalf("list policy: %d %s", w.Code, w.Body.String())
	}
	enabled = false
	update(&enabled)
	options = f.call("reservation-options", nil)
	if options.Code != 200 || !strings.Contains(options.Body.String(), `"autoConfirm":false`) {
		t.Fatalf("explicit false must disable: %d %s", options.Code, options.Body.String())
	}
}

func TestReservationAutoConfirmMigrationIsReversible(t *testing.T) {
	f := newOnlineReservationFixture(t)
	ctx := context.Background()
	if _, err := f.api.db.Exec(ctx, `UPDATE locations SET reservation_auto_confirm=true WHERE id=$1`, f.s.LocationID); err != nil {
		t.Fatal(err)
	}
	tx, err := f.api.db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	for _, direction := range []string{"down", "up"} {
		data, err := os.ReadFile("../../../migrations/000180_reservation_auto_confirm." + direction + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		if _, err = tx.Exec(ctx, string(data)); err != nil {
			t.Fatal(err)
		}
	}
	var enabled bool
	if err := tx.QueryRow(ctx, `SELECT reservation_auto_confirm FROM locations WHERE id=$1`, f.s.LocationID).Scan(&enabled); err != nil || enabled {
		t.Fatalf("up must restore manual default: %v %v", enabled, err)
	}
	if err := tx.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	if err := f.api.db.QueryRow(ctx, `SELECT reservation_auto_confirm FROM locations WHERE id=$1`, f.s.LocationID).Scan(&enabled); err != nil || !enabled {
		t.Fatalf("transactional test must preserve stored policy: %v %v", enabled, err)
	}
}
