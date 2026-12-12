package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"math/big"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestOrderRevisionIsDurableMonotonicAndReturnedByAPI(t *testing.T) {
	db := integrationPool(t)
	s := seedInventoryScope(t, db)
	ctx := context.Background()
	var id, first string
	if err := db.QueryRow(ctx, `INSERT INTO orders(organization_id,location_id,channel,status) VALUES($1,$2,'mostrador','nuevo') RETURNING id::text,revision::text`, s.OrganizationID, s.LocationID).Scan(&id, &first); err != nil {
		t.Fatal(err)
	}
	tx, err := db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, `UPDATE orders SET notes='rolled back' WHERE id=$1`, id); err != nil {
		t.Fatal(err)
	}
	if err = tx.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	var afterRollback, second string
	if err = db.QueryRow(ctx, `SELECT revision::text FROM orders WHERE id=$1`, id).Scan(&afterRollback); err != nil {
		t.Fatal(err)
	}
	if afterRollback != first {
		t.Fatal("rollback changed the persisted revision")
	}
	if err = db.QueryRow(ctx, `UPDATE orders SET notes='confirmed' WHERE id=$1 RETURNING revision::text`, id).Scan(&second); err != nil {
		t.Fatal(err)
	}
	a, okA := new(big.Int).SetString(first, 10)
	b, okB := new(big.Int).SetString(second, 10)
	if !okA || !okB || b.Cmp(a) <= 0 {
		t.Fatalf("non-monotonic revisions: %s → %s", first, second)
	}
	api := New(db)
	r := httptest.NewRequest(http.MethodGet, "/", nil)
	r.SetPathValue("id", id)
	r = r.WithContext(context.WithValue(r.Context(), scopeKey{}, s))
	w := httptest.NewRecorder()
	api.getOrder(w, r)
	if w.Code != 200 {
		t.Fatalf("detail: %d %s", w.Code, w.Body.String())
	}
	var body struct{ ID, Version string }
	if err = json.Unmarshal(w.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.ID != id || body.Version != second {
		t.Fatalf("API omitted authoritative revision: %+v", body)
	}
	stale := idempotentRequest(api.updateOrder, s, id, "stale-edit", fmt.Sprintf(`{"expectedVersion":%q,"notes":"overwrite","items":[{"name":"Plato sin guardar","qty":1,"unitPrice":1}]}`, first))
	if stale.Code != 409 {
		t.Fatalf("stale edit must conflict before replacing lines: %d %s", stale.Code, stale.Body.String())
	}
	var failure struct{ Code string }
	if err = json.Unmarshal(stale.Body.Bytes(), &failure); err != nil || failure.Code != "order_changed" {
		t.Fatalf("wrong conflict: %s", stale.Body.String())
	}
	var notes, unchanged string
	if err = db.QueryRow(ctx, `SELECT notes,revision::text FROM orders WHERE id=$1`, id).Scan(&notes, &unchanged); err != nil {
		t.Fatal(err)
	}
	if notes != "confirmed" || unchanged != second {
		t.Fatal("stale edit changed the order")
	}
}
