package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestTransferOrderTable(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	outsider := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()

	seed := func(query string, args ...any) string {
		t.Helper()
		var id string
		if err := pool.QueryRow(ctx, query, args...).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}

	otherWaiter := s
	otherWaiter.UserID = seed(`INSERT INTO users(organization_id,email,full_name,password_hash) VALUES($1,'waiter2@transfer.test','Otro mozo','test') RETURNING id`, s.OrganizationID)

	tableA := seed(`INSERT INTO tables(organization_id,location_id,name,seats,zone,service_type,qr_token,qr_enabled) VALUES($1,$2,'Mesa A',4,'Principal','table',md5(random()::text||clock_timestamp()::text),true) RETURNING id`, s.OrganizationID, s.LocationID)
	tableB := seed(`INSERT INTO tables(organization_id,location_id,name,seats,zone,service_type,qr_token,qr_enabled) VALUES($1,$2,'Mesa B',4,'Terraza','table',md5(random()::text||clock_timestamp()::text),true) RETURNING id`, s.OrganizationID, s.LocationID)
	tableC := seed(`INSERT INTO tables(organization_id,location_id,name,seats,zone,service_type,qr_token,qr_enabled) VALUES($1,$2,'Mesa C',4,'Terraza','table',md5(random()::text||clock_timestamp()::text),true) RETURNING id`, s.OrganizationID, s.LocationID)
	tableReserved := seed(`INSERT INTO tables(organization_id,location_id,name,seats,zone,service_type,qr_token,qr_enabled) VALUES($1,$2,'Mesa Reservada',4,'Principal','table',md5(random()::text||clock_timestamp()::text),true) RETURNING id`, s.OrganizationID, s.LocationID)
	counter := seed(`INSERT INTO tables(organization_id,location_id,name,seats,zone,service_type,qr_token,qr_enabled) VALUES($1,$2,'Barra 1',2,'Barra','counter',md5(random()::text||clock_timestamp()::text),true) RETURNING id`, s.OrganizationID, s.LocationID)
	foreignTable := seed(`INSERT INTO tables(organization_id,location_id,name,seats,zone,service_type,qr_token,qr_enabled) VALUES($1,$2,'Mesa Ajena',4,'Principal','table',md5(random()::text||clock_timestamp()::text),true) RETURNING id`, outsider.OrganizationID, outsider.LocationID)

	resA := seed(`INSERT INTO reservations(organization_id,location_id,customer_name,starts_at,guests,status,duration_minutes,tolerance_minutes,table_id)
		VALUES($1,$2,'Cliente A',now()-interval '2 minutes',2,'seated',120,15,$3) RETURNING id`, s.OrganizationID, s.LocationID, tableA)
	_ = seed(`INSERT INTO reservations(organization_id,location_id,customer_name,starts_at,guests,status,duration_minutes,tolerance_minutes,table_id)
		VALUES($1,$2,'Cliente Reservado',now()+interval '5 minutes',2,'confirmed',120,15,$3) RETURNING id`, s.OrganizationID, s.LocationID, tableReserved)

	kitchenProd := seed(`INSERT INTO products(organization_id,sku,name,price,product_type,quantity_control,service_destination) VALUES($1,'TR-K','Lomo Saltado',32,'prepared','none','kitchen') RETURNING id`, s.OrganizationID)
	directProd := seed(`INSERT INTO products(organization_id,sku,name,price,product_type,quantity_control,service_destination) VALUES($1,'TR-D','Chicha Morada',10,'prepared','none','direct') RETURNING id`, s.OrganizationID)

	call := func(sc scope, method, id, item, body string, h http.HandlerFunc, want int) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest(method, "/", strings.NewReader(body))
		r.SetPathValue("id", id)
		r.SetPathValue("itemId", item)
		r = r.WithContext(context.WithValue(r.Context(), scopeKey{}, sc))
		w := httptest.NewRecorder()
		h(w, r)
		if w.Code != want {
			t.Fatalf("%s %s: status %d want %d: %s", method, id, w.Code, want, w.Body.String())
		}
		return w
	}

	// Open order on tableA (linked to seated reservation resA) with kitchen + direct items.
	wA := call(s, "POST", "", "", fmt.Sprintf(`{"channel":"salon","tableId":%q,"sendToKitchen":true,"items":[{"productId":%q,"qty":1},{"productId":%q,"qty":1}]}`, tableA, kitchenProd, directProd), api.createOrder, 201)
	var orderA order
	if err := json.Unmarshal(wA.Body.Bytes(), &orderA); err != nil {
		t.Fatal(err)
	}
	// Open a second order on tableC to test destination-occupied rejection.
	_ = call(s, "POST", "", "", fmt.Sprintf(`{"channel":"salon","tableId":%q,"sendToKitchen":true,"items":[{"productId":%q,"qty":1}]}`, tableC, directProd), api.createOrder, 201)

	// Guardrails before moving:
	// 1. Same table -> 400
	call(s, "PATCH", orderA.ID, "", fmt.Sprintf(`{"tableId":%q}`, tableA), api.transferOrderTable, 400)
	// 2. Counter destination -> 409
	badCounter := call(s, "PATCH", orderA.ID, "", fmt.Sprintf(`{"tableId":%q}`, counter), api.transferOrderTable, 409)
	if !strings.Contains(badCounter.Body.String(), "counter_not_table") {
		t.Fatalf("expected counter_not_table, got %s", badCounter.Body.String())
	}
	// 3. Occupied destination -> 409
	badOcc := call(s, "PATCH", orderA.ID, "", fmt.Sprintf(`{"tableId":%q}`, tableC), api.transferOrderTable, 409)
	if !strings.Contains(badOcc.Body.String(), "table_occupied") {
		t.Fatalf("expected table_occupied, got %s", badOcc.Body.String())
	}
	// 4. Reserved destination -> 409
	badRes := call(s, "PATCH", orderA.ID, "", fmt.Sprintf(`{"tableId":%q}`, tableReserved), api.transferOrderTable, 409)
	if !strings.Contains(badRes.Body.String(), "table_reserved") {
		t.Fatalf("expected table_reserved, got %s", badRes.Body.String())
	}
	// 5. Foreign waiter -> 403
	call(otherWaiter, "PATCH", orderA.ID, "", fmt.Sprintf(`{"tableId":%q}`, tableB), api.transferOrderTable, 403)
	// 6. Foreign org -> 404; foreign destination table -> 404
	call(outsider, "PATCH", orderA.ID, "", fmt.Sprintf(`{"tableId":%q}`, foreignTable), api.transferOrderTable, 404)
	call(s, "PATCH", orderA.ID, "", fmt.Sprintf(`{"tableId":%q}`, foreignTable), api.transferOrderTable, 404)

	// Happy path: transfer orderA from tableA to free tableB while kitchen ticket is pending.
	movedResp := call(s, "PATCH", orderA.ID, "", fmt.Sprintf(`{"tableId":%q}`, tableB), api.transferOrderTable, 200)
	var moved order
	if err := json.Unmarshal(movedResp.Body.Bytes(), &moved); err != nil {
		t.Fatal(err)
	}
	if moved.TableID != tableB || moved.TableName != "Mesa B" {
		t.Fatalf("expected Mesa B (%s), got %s (%s)", tableB, moved.TableName, moved.TableID)
	}
	if moved.WaiterID != s.UserID || len(moved.Items) != 2 || len(moved.ServiceItems) != 2 {
		t.Fatalf("order data must be preserved: waiter=%s items=%d serviceItems=%d", moved.WaiterID, len(moved.Items), len(moved.ServiceItems))
	}

	// Linked seated reservation must have moved to tableB.
	var resTableID, resOrderID string
	if err := pool.QueryRow(ctx, `SELECT table_id::text, COALESCE(order_id::text,'') FROM reservations WHERE id=$1`, resA).Scan(&resTableID, &resOrderID); err != nil {
		t.Fatal(err)
	}
	if resTableID != tableB || resOrderID != orderA.ID {
		t.Fatalf("expected seated reservation on tableB (%s) linked to %s, got table=%s order=%s", tableB, orderA.ID, resTableID, resOrderID)
	}

	// Audit log must record order.table_transferred.
	var auditCount int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM audit_log WHERE organization_id=$1 AND action='order.table_transferred' AND entity_id=$2`, s.OrganizationID, orderA.ID).Scan(&auditCount); err != nil || auditCount != 1 {
		t.Fatalf("expected 1 order.table_transferred audit entry, got %d (err=%v)", auditCount, err)
	}

	// Kitchen tickets must now show Mesa B.
	kdsResp := call(s, "GET", "", "", "", api.listKitchenTickets, 200)
	if !strings.Contains(kdsResp.Body.String(), `"Mesa B"`) || strings.Contains(kdsResp.Body.String(), `"Mesa A"`) {
		t.Fatalf("KDS should show Mesa B instead of Mesa A: %s", kdsResp.Body.String())
	}

	// Deliver all items and close the bill -> transfer must now be forbidden with 409 bill_already_closed.
	var kitchenTicketID string
	if err := pool.QueryRow(ctx, `SELECT id::text FROM order_kitchen_rounds WHERE order_id=$1 LIMIT 1`, orderA.ID).Scan(&kitchenTicketID); err != nil {
		kitchenTicketID = orderA.ID
	}
	call(s, "PATCH", kitchenTicketID, "", `{"status":"preparando","destination":"kitchen"}`, api.updateKitchenTicketStatus, 204)
	call(s, "PATCH", kitchenTicketID, "", `{"status":"listo","destination":"kitchen"}`, api.updateKitchenTicketStatus, 204)
	refreshed := call(s, "GET", orderA.ID, "", "", api.getOrder, 200)
	var beforeDeliver order
	if err := json.Unmarshal(refreshed.Body.Bytes(), &beforeDeliver); err != nil {
		t.Fatal(err)
	}
	for _, si := range beforeDeliver.ServiceItems {
		call(s, "PATCH", orderA.ID, si.ID, "", api.deliverOrderServiceItem, 200)
	}
	call(s, "POST", orderA.ID, "", "", api.closeOrderBill, 200)

	closedResp := call(s, "PATCH", orderA.ID, "", fmt.Sprintf(`{"tableId":%q}`, tableA), api.transferOrderTable, 409)
	if !strings.Contains(closedResp.Body.String(), "bill_already_closed") {
		t.Fatalf("expected bill_already_closed after closing bill, got %s", closedResp.Body.String())
	}
}
