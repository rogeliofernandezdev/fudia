package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	servicecontracts "github.com/foods-platform/foods-backend/internal/modules/service/contracts"
)

func TestConciergeReservations(t *testing.T) {
	pool := integrationPool(t)
	s, other := seedInventoryScope(t, pool), seedInventoryScope(t, pool)
	ctx := context.Background()
	t.Setenv("FUDIA_CONCIERGE_API_KEY", "reservation-test-key")
	t.Setenv("FUDIA_CONCIERGE_LEGACY_AUTH", "true")
	for _, tenant := range []scope{s, other} {
		if _, err := pool.Exec(ctx, `INSERT INTO organization_modules(organization_id,module_key,active)
		 VALUES($1,'whatsapp_bot',true),($1,'reservas',true)
		 ON CONFLICT(organization_id,module_key) DO UPDATE SET active=true`, tenant.OrganizationID); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := pool.Exec(ctx, `UPDATE locations SET timezone='America/Lima',reservation_deposit_amount=35,reservation_tolerance_minutes=20 WHERE id=$1`, s.LocationID); err != nil {
		t.Fatal(err)
	}
	var token string
	if err := pool.QueryRow(ctx, `INSERT INTO tables(organization_id,location_id,name,seats,qr_token,qr_enabled) VALUES($1,$2,'Mesa del QR',4,replace(gen_random_uuid()::text,'-',''),true) RETURNING qr_token`, s.OrganizationID, s.LocationID).Scan(&token); err != nil {
		t.Fatal(err)
	}
	api := New(pool)
	routes := api.Routes()
	call := func(method, path string, body any, authenticated bool) *httptest.ResponseRecorder {
		data, _ := json.Marshal(body)
		req := httptest.NewRequest(method, "/v1/integrations/concierge/"+token+path, bytes.NewReader(data))
		if authenticated {
			req.Header.Set("X-Fudia-Concierge-Key", "reservation-test-key")
		}
		rec := httptest.NewRecorder()
		routes.ServeHTTP(rec, req)
		return rec
	}
	if rec := call("GET", "/reservation-options", nil, false); rec.Code != 401 {
		t.Fatalf("no auth: %d %s", rec.Code, rec.Body.String())
	}
	optionsRec := call("GET", "/reservation-options", nil, true)
	var options servicecontracts.ReservationOptions
	if optionsRec.Code != 200 || json.Unmarshal(optionsRec.Body.Bytes(), &options) != nil {
		t.Fatalf("options: %d %s", optionsRec.Code, optionsRec.Body.String())
	}
	if options.Timezone != "America/Lima" || options.DepositAmount != "35.00" || options.ToleranceMinutes != 20 {
		t.Fatalf("local policy: %+v", options)
	}
	zone, _ := time.LoadLocation(options.Timezone)
	start := time.Now().In(zone).Add(24 * time.Hour).Truncate(time.Minute)
	in := servicecontracts.ReservationRequest{ConversationID: "web-conversation", RequestID: "reservation-one", CustomerName: "Ana Pérez", CustomerPhone: "51987654321", Date: start.Format("2006-01-02"), Time: start.Format("15:04"), Guests: 4, Notes: "Cerca de la ventana", ExpectedDepositAmount: options.DepositAmount, ExpectedToleranceMinutes: options.ToleranceMinutes}
	var results [4]*httptest.ResponseRecorder
	var group sync.WaitGroup
	for i := range results {
		group.Add(1)
		go func(i int) { defer group.Done(); results[i] = call("POST", "/reservations", in, true) }(i)
	}
	group.Wait()
	for _, rec := range results {
		if rec.Code != 200 {
			t.Fatalf("create/replay: %d %s", rec.Code, rec.Body.String())
		}
		if strings.Contains(rec.Body.String(), `"id"`) || strings.Contains(rec.Body.String(), `"code"`) {
			t.Fatal("receipt exposed an internal identifier")
		}
		if rec.Body.String() != results[0].Body.String() {
			t.Fatal("replay changed the receipt")
		}
	}
	var count, guests int
	var status, customer, phone string
	var tableID, actorID *string
	var saved time.Time
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM reservations WHERE organization_id=$1 AND location_id=$2`, s.OrganizationID, s.LocationID).Scan(&count); err != nil || count != 1 {
		t.Fatalf("one reservation: %d %v", count, err)
	}
	if err := pool.QueryRow(ctx, `SELECT customer_name,customer_phone,status,guests,table_id::text,created_by::text,starts_at FROM reservations WHERE organization_id=$1 AND location_id=$2`, s.OrganizationID, s.LocationID).Scan(&customer, &phone, &status, &guests, &tableID, &actorID, &saved); err != nil {
		t.Fatal(err)
	}
	if status != "pending" || customer != in.CustomerName || phone != in.CustomerPhone || guests != 4 || tableID == nil || actorID != nil || !saved.Equal(start) {
		t.Fatalf("manual reservation must claim a table without a human actor: %s %s %s %v", status, customer, phone, saved)
	}
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM customers WHERE organization_id=$1 AND display_name=$2`, s.OrganizationID, in.CustomerName).Scan(&count); err != nil || count != 1 {
		t.Fatalf("customer: %d %v", count, err)
	}
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM reservations WHERE organization_id=$1`, other.OrganizationID).Scan(&count); err != nil || count != 0 {
		t.Fatalf("other tenant: %d %v", count, err)
	}
	changed := in
	changed.Guests = 5
	if rec := call("POST", "/reservations", changed, true); rec.Code != 409 || !strings.Contains(rec.Body.String(), "idempotency_payload_conflict") {
		t.Fatalf("payload change: %d %s", rec.Code, rec.Body.String())
	}
	changed = in
	changed.RequestID = "policy-change"
	changed.ExpectedDepositAmount = "0.00"
	if rec := call("POST", "/reservations", changed, true); rec.Code != 409 || !strings.Contains(rec.Body.String(), "reservation_policy_changed") {
		t.Fatalf("policy change: %d %s", rec.Code, rec.Body.String())
	}
	changed = in
	changed.RequestID = "past"
	changed.Date = "2020-01-01"
	if rec := call("POST", "/reservations", changed, true); rec.Code != 400 {
		t.Fatalf("past date: %d %s", rec.Code, rec.Body.String())
	}
	for _, field := range []string{"tableId", "customerId", "organizationId", "locationId"} {
		var injected map[string]any
		data, _ := json.Marshal(in)
		_ = json.Unmarshal(data, &injected)
		injected[field] = other.LocationID
		if rec := call("POST", "/reservations", injected, true); rec.Code != 400 {
			t.Fatalf("injected %s: %d %s", field, rec.Code, rec.Body.String())
		}
	}
	if _, err := pool.Exec(ctx, `UPDATE organization_modules SET active=false WHERE organization_id=$1 AND module_key='reservas'`, s.OrganizationID); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"/reservation-options", "/reservations"} {
		method := "GET"
		if path == "/reservations" {
			method = "POST"
		}
		if rec := call(method, path, in, true); rec.Code != 403 {
			t.Fatalf("disabled %s: %d %s", path, rec.Code, rec.Body.String())
		}
	}
	// Re-enabling a stored switch does not override a plan that excludes Reservas.
	if _, err := pool.Exec(ctx, `UPDATE organization_modules SET active=true WHERE organization_id=$1 AND module_key='reservas'`, s.OrganizationID); err != nil {
		t.Fatal(err)
	}
	var planID string
	if err := pool.QueryRow(ctx, `INSERT INTO subscription_plans(code,name,currency,terms_version,monthly_price,annual_price,module_keys) VALUES($1,'Sin reservas','PEN','test',10,100,ARRAY['whatsapp_bot']) RETURNING id::text`, fmt.Sprintf("no-res-%d", time.Now().UnixNano())).Scan(&planID); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(ctx, `DELETE FROM organization_subscriptions WHERE organization_id=$1`, s.OrganizationID)
		_, _ = pool.Exec(ctx, `DELETE FROM subscription_plans WHERE id=$1`, planID)
	})
	if _, err := pool.Exec(ctx, `INSERT INTO organization_subscriptions(organization_id,plan_id,status,price_amount,currency,billing_cycle,current_period_starts_at,current_period_ends_at,renews_at,terms_version,terms_accepted_at) VALUES($1,$2,'active',10,'PEN','monthly',now(),now()+interval '30 days',now()+interval '30 days','test',now())`, s.OrganizationID, planID); err != nil {
		t.Fatal(err)
	}
	if rec := call("GET", "/reservation-options", nil, true); rec.Code != 403 {
		t.Fatalf("plan exclusion: %d %s", rec.Code, rec.Body.String())
	}
}
