package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
)

// Ubicar al cliente («En mesa») exige mesa: la elegida o la que ya tenía la
// reserva. El tiempo por sí solo nunca completa la asistencia.
func TestReservationSeatingRequiresTableAndKeepsAttendanceUntilAccountCompletion(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()
	var tableID, reservationID string
	if err := pool.QueryRow(ctx, `INSERT INTO tables(organization_id,location_id,name,seats,zone,qr_token) VALUES($1,$2,'Mesa ubicación',4,'Principal',md5(random()::text||clock_timestamp()::text)) RETURNING id`, s.OrganizationID, s.LocationID).Scan(&tableID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO reservations(organization_id,location_id,customer_name,starts_at,guests,status,duration_minutes) VALUES($1,$2,'Rosa Llegada',now()+interval '1 hour',2,'confirmed',90) RETURNING id`, s.OrganizationID, s.LocationID).Scan(&reservationID); err != nil {
		t.Fatal(err)
	}
	patch := func(body string) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest("PATCH", "/v1/admin/reservations/"+reservationID+"/status", bytes.NewReader([]byte(body)))
		req.SetPathValue("id", reservationID)
		req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, s))
		rec := httptest.NewRecorder()
		api.updateReservationStatus(rec, req)
		return rec
	}
	list := func(status string) []reservationView {
		t.Helper()
		req := httptest.NewRequest("GET", "/v1/admin/reservations?status="+status+"&page=1&pageSize=20", nil)
		req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, s))
		rec := httptest.NewRecorder()
		api.listReservations(rec, req)
		if rec.Code != 200 {
			t.Fatalf("list reservations %q: %d %s", status, rec.Code, rec.Body.String())
		}
		var page struct{ Items []reservationView }
		if err := json.Unmarshal(rec.Body.Bytes(), &page); err != nil {
			t.Fatal(err)
		}
		return page.Items
	}

	if rec := patch(`{"status":"seated"}`); rec.Code != 400 || !strings.Contains(rec.Body.String(), "seat_table_required") {
		t.Fatalf("seating without a table must be rejected: %d %s", rec.Code, rec.Body.String())
	}
	if rec := patch(`{"status":"seated","tableId":"` + tableID + `"}`); rec.Code != 204 {
		t.Fatalf("seat at table: %d %s", rec.Code, rec.Body.String())
	}
	seated := list("seated")
	if len(seated) != 1 || seated[0].Status != "seated" || seated[0].TableName != "Mesa ubicación" {
		t.Fatalf("seated reservation must keep its table: %#v", seated)
	}
	if rec := patch(`{"status":"attended"}`); rec.Code != 400 {
		t.Fatalf("attended is read-only: %d %s", rec.Code, rec.Body.String())
	}

	// Aunque termine el horario, la atención sigue en mesa hasta cerrar y pagar.
	if _, err := pool.Exec(ctx, `UPDATE reservations SET starts_at=now()-interval '3 hours' WHERE id=$1`, reservationID); err != nil {
		t.Fatal(err)
	}
	if items := list("seated"); len(items) != 1 {
		t.Fatalf("elapsed time must not complete attendance: %#v", items)
	}
	attended := list("attended")
	if len(attended) != 0 {
		t.Fatalf("attendance requires a completed account: %#v", attended)
	}
}

// Una reserva online puede asignar una mesa con menos sillas configuradas que
// la cantidad de personas; durante su tolerancia el personal debe poder ubicarla.
func TestReservationSeatingWithinToleranceAllowsLargerGroupOnAssignedTable(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()
	var tableID, reservationID string
	if err := pool.QueryRow(ctx, `INSERT INTO tables(organization_id,location_id,name,seats,zone,qr_token) VALUES($1,$2,'Mesa 2',2,'Principal',md5(random()::text||clock_timestamp()::text)) RETURNING id`, s.OrganizationID, s.LocationID).Scan(&tableID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO reservations(organization_id,location_id,table_id,customer_name,starts_at,guests,status,duration_minutes,tolerance_minutes) VALUES($1,$2,$3,'Juan Gabriel',now()-interval '30 seconds',6,'confirmed',60,10) RETURNING id`, s.OrganizationID, s.LocationID, tableID).Scan(&reservationID); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest("PATCH", "/v1/admin/reservations/"+reservationID+"/status", bytes.NewReader([]byte(`{"status":"seated","tableId":"`+tableID+`"}`)))
	req.SetPathValue("id", reservationID)
	req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, s))
	rec := httptest.NewRecorder()
	api.updateReservationStatus(rec, req)
	if rec.Code != 204 {
		t.Fatalf("seating within tolerance on assigned 2-seat table for 6 guests must succeed: %d %s", rec.Code, rec.Body.String())
	}
}
