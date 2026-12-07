package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestReservationEditPolicyIsProjectedAndEnforced(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	ctx := context.Background()
	api := New(pool)
	request := func(id string) *httptest.ResponseRecorder {
		body := fmt.Sprintf(`{"customerName":"Nombre editado","startsAt":%q,"guests":2,"durationMinutes":90}`, time.Now().Add(4*time.Hour).UTC().Format(time.RFC3339))
		req := httptest.NewRequest("PATCH", "/v1/admin/reservations/"+id, bytes.NewBufferString(body))
		req.SetPathValue("id", id)
		req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, s))
		rec := httptest.NewRecorder()
		api.updateReservation(rec, req)
		return rec
	}
	for _, status := range []string{"pending", "confirmed", "seated", "attended", "cancelled", "no_show"} {
		for _, future := range []bool{false, true} {
			start := time.Now().Add(-time.Minute)
			if future {
				start = time.Now().Add(time.Hour)
			}
			var id string
			if err := pool.QueryRow(ctx, `INSERT INTO reservations(organization_id,location_id,customer_name,starts_at,guests,status,duration_minutes) VALUES($1,$2,'Reserva de prueba',$3,2,$4,90) RETURNING id`, s.OrganizationID, s.LocationID, start, status).Scan(&id); err != nil {
				t.Fatal(err)
			}
			req := httptest.NewRequest("GET", "/v1/admin/reservations?pageSize=100", nil)
			req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, s))
			rec := httptest.NewRecorder()
			api.listReservations(rec, req)
			if rec.Code != 200 {
				t.Fatalf("list: %d %s", rec.Code, rec.Body.String())
			}
			var result struct {
				Items []struct {
					ID      string `json:"id"`
					CanEdit bool   `json:"canEdit"`
				}
			}
			if err := json.Unmarshal(rec.Body.Bytes(), &result); err != nil {
				t.Fatal(err)
			}
			allowed := future && (status == "pending" || status == "confirmed")
			found := false
			for _, item := range result.Items {
				if item.ID == id {
					found = true
					if item.CanEdit != allowed {
						t.Fatalf("canEdit %s future=%t: %t", status, future, item.CanEdit)
					}
				}
			}
			if !found {
				t.Fatal("reservation missing")
			}
			edited := request(id)
			if allowed && edited.Code != 200 {
				t.Fatalf("future %s edit: %d %s", status, edited.Code, edited.Body.String())
			}
			if !allowed && (edited.Code != 409 || !strings.Contains(edited.Body.String(), "reservation_not_editable")) {
				t.Fatalf("readonly %s future=%t: %d %s", status, future, edited.Code, edited.Body.String())
			}
			if !allowed {
				var name string
				if err := pool.QueryRow(ctx, `SELECT customer_name FROM reservations WHERE id=$1`, id).Scan(&name); err != nil || name != "Reserva de prueba" {
					t.Fatal("readonly reservation changed")
				}
			}
		}
	}
	other := seedInventoryScope(t, pool)
	var hidden string
	if err := pool.QueryRow(ctx, `INSERT INTO reservations(organization_id,location_id,customer_name,starts_at,guests,status) VALUES($1,$2,'Ajena',now()+interval '1 hour',2,'pending') RETURNING id`, other.OrganizationID, other.LocationID).Scan(&hidden); err != nil {
		t.Fatal(err)
	}
	if rec := request(hidden); rec.Code != 404 {
		t.Fatalf("cross-tenant edit: %d %s", rec.Code, rec.Body.String())
	}
}
