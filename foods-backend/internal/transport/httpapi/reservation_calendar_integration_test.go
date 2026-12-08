package httpapi

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"testing"
	"time"
)

func TestReservationCalendarReturnsWholeLocalPeriodAndPreservesTenantScope(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	other := seedInventoryScope(t, pool)
	ctx := context.Background()
	if _, err := pool.Exec(ctx, `UPDATE locations SET timezone='America/Lima' WHERE id=$1`, s.LocationID); err != nil {
		t.Fatal(err)
	}
	// 120 local-day reservations exceed the ordinary page cap. Both calendar boundaries are UTC+5.
	if _, err := pool.Exec(ctx, `INSERT INTO reservations(organization_id,location_id,customer_name,starts_at,guests,status,duration_minutes)
	 SELECT $1,$2,'Cliente calendario '||n,'2030-12-07 17:00:00+00'::timestamptz,2,'confirmed',90 FROM generate_series(1,120) n`, s.OrganizationID, s.LocationID); err != nil {
		t.Fatal(err)
	}
	for _, item := range []struct {
		name, start string
		duration    int
	}{
		{"Cruza medianoche", "2030-12-07T04:30:00Z", 90},
		{"Termina al inicio", "2030-12-07T04:00:00Z", 60},
		{"Comienza al final", "2030-12-08T05:00:00Z", 90},
		{"Después de medianoche UTC", "2030-12-08T04:30:00Z", 90},
	} {
		if _, err := pool.Exec(ctx, `INSERT INTO reservations(organization_id,location_id,customer_name,starts_at,guests,status,duration_minutes) VALUES($1,$2,$3,$4::timestamptz,2,'confirmed',$5)`, s.OrganizationID, s.LocationID, item.name, item.start, item.duration); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := pool.Exec(ctx, `INSERT INTO reservations(organization_id,location_id,customer_name,starts_at,guests,status) VALUES($1,$2,'Ajena','2030-12-07 17:00:00+00',2,'confirmed')`, other.OrganizationID, other.LocationID); err != nil {
		t.Fatal(err)
	}
	api := New(pool)
	query := func(parameters string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("GET", "/v1/admin/reservations?"+parameters, nil)
		req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, s))
		rec := httptest.NewRecorder()
		api.listReservations(rec, req)
		return rec
	}
	rec := query("view=calendar&from=2030-12-07&to=2030-12-08&pageSize=1")
	if rec.Code != 200 {
		t.Fatalf("calendar: %d %s", rec.Code, rec.Body.String())
	}
	var response struct {
		Items      []reservationView
		Total      int
		ObservedAt string
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	if observed, err := time.Parse(time.RFC3339Nano, response.ObservedAt); err != nil || time.Since(observed) > time.Minute || time.Until(observed) > time.Second {
		t.Fatalf("invalid server clock %q: %v", response.ObservedAt, err)
	}
	if len(response.Items) != 122 || response.Total != 122 {
		t.Fatalf("calendar truncated or outside local interval: %d/%d", len(response.Items), response.Total)
	}
	for _, item := range response.Items {
		if item.CustomerName == "Ajena" || item.CustomerName == "Termina al inicio" || item.CustomerName == "Comienza al final" {
			t.Fatalf("out-of-scope reservation: %s", item.CustomerName)
		}
	}
	for _, parameters := range []string{"view=calendar", "view=calendar&from=2030-12-08&to=2030-12-07", "view=calendar&from=2030-12-01&to=2031-02-01", "from=2030-12-07&to=2030-12-08"} {
		if invalid := query(parameters); invalid.Code != 400 {
			t.Fatalf("invalid range accepted (%s): %d", parameters, invalid.Code)
		}
	}
	if rec = query("view=calendar&from=2030-12-07&to=2030-12-08&q=medianoche&status=confirmed"); rec.Code != 200 {
		t.Fatal(rec.Body.String())
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	if len(response.Items) != 2 {
		t.Fatalf("calendar did not apply search/status: %d", len(response.Items))
	}
}
