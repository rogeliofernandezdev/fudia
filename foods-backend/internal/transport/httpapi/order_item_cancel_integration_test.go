package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"testing"
	"time"
)

func TestCancelUnstartedOrderItemReversesStockAndKeepsOrderOpen(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()
	nonce := time.Now().UnixNano()

	var tableID, kitchenProduct, secondProduct string
	if err := pool.QueryRow(ctx, `INSERT INTO tables(organization_id,location_id,name,seats) VALUES($1,$2,$3,4) RETURNING id::text`, s.OrganizationID, s.LocationID, fmt.Sprintf("Mesa CI %d", nonce)).Scan(&tableID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO products(organization_id,sku,name,price,active,product_type,quantity_control,service_destination) VALUES($1,$2,'Lomo Saltado',30,true,'prepared','none','kitchen') RETURNING id::text`, s.OrganizationID, fmt.Sprintf("CI-A-%d", nonce)).Scan(&kitchenProduct); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO products(organization_id,sku,name,price,active,product_type,quantity_control,service_destination) VALUES($1,$2,'Arroz con Mariscos',20,true,'prepared','portions','kitchen') RETURNING id::text`, s.OrganizationID, fmt.Sprintf("CI-B-%d", nonce)).Scan(&secondProduct); err != nil {
		t.Fatal(err)
	}
	var day string
	if err := pool.QueryRow(ctx, `SELECT (now() AT TIME ZONE timezone)::date::text FROM locations WHERE id=$1`, s.LocationID).Scan(&day); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO product_availability(organization_id,location_id,product_id,business_date,portion_quantity,sold_quantity,manual_status) VALUES($1,$2,$3,$4::date,10,0,'available')`, s.OrganizationID, s.LocationID, secondProduct, day); err != nil {
		t.Fatal(err)
	}

	req := httptest.NewRequest("POST", "/v1/admin/orders", bytes.NewBufferString(fmt.Sprintf(`{"channel":"salon","tableId":%q,"items":[{"productId":%q,"qty":1},{"productId":%q,"qty":2}]}`, tableID, kitchenProduct, secondProduct)))
	req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, s))
	rec := httptest.NewRecorder()
	api.createOrder(rec, req)
	if rec.Code != 201 {
		t.Fatalf("create order: %d %s", rec.Code, rec.Body.String())
	}
	var created struct {
		ID           string `json:"id"`
		Items        []struct{ ID, ProductID string }
		ServiceItems []struct{ ID, OrderItemID string }
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &created); err != nil || len(created.Items) != 2 {
		t.Fatalf("parse order: %v %s", err, rec.Body.String())
	}

	var firstItemID, secondItemID, firstServiceID string
	for _, it := range created.Items {
		if it.ProductID == kitchenProduct {
			firstItemID = it.ID
		} else {
			secondItemID = it.ID
		}
	}
	for _, si := range created.ServiceItems {
		if si.OrderItemID == firstItemID {
			firstServiceID = si.ID
		}
	}
	// Simula que el primer plato ya entró en preparación mientras el segundo sigue sin iniciar.
	if _, err := pool.Exec(ctx, `UPDATE order_service_items SET status='preparando' WHERE id=$1 AND organization_id=$2`, firstServiceID, s.OrganizationID); err != nil {
		t.Fatal(err)
	}

	cancelItem := func(itemID, body string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "/v1/admin/orders/"+created.ID+"/items/"+itemID+"/cancel", bytes.NewBufferString(body))
		r.SetPathValue("id", created.ID)
		r.SetPathValue("itemId", itemID)
		r = r.WithContext(context.WithValue(r.Context(), scopeKey{}, s))
		w := httptest.NewRecorder()
		api.cancelOrderItem(w, r)
		return w
	}

	// El plato en preparación no se puede cancelar.
	if w := cancelItem(firstItemID, `{"reason":"Ya cocinando"}`); w.Code != 409 {
		t.Fatalf("started item must be rejected with 409, got %d %s", w.Code, w.Body.String())
	}

	// El segundo plato (confirmado, no iniciado) sí se cancela y devuelve las 2 porciones.
	w := cancelItem(secondItemID, `{"reason":"Cliente cambió de opinión"}`)
	if w.Code != 200 {
		t.Fatalf("cancel unstarted item: %d %s", w.Code, w.Body.String())
	}
	var updated struct {
		Total string `json:"total"`
		Items []struct{ ID string }
	}
	if err := json.Unmarshal(w.Body.Bytes(), &updated); err != nil || len(updated.Items) != 1 || updated.Total != "30.00" {
		t.Fatalf("updated order mismatch: %+v %s", updated, w.Body.String())
	}
	var sold int
	if err := pool.QueryRow(ctx, `SELECT sold_quantity FROM product_availability WHERE organization_id=$1 AND location_id=$2 AND product_id=$3 AND business_date=$4::date`, s.OrganizationID, s.LocationID, secondProduct, day).Scan(&sold); err != nil || sold != 0 {
		t.Fatalf("portions must be reversed to 0, got sold=%d err=%v", sold, err)
	}
}
