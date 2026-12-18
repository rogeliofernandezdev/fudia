package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

type noticeFeed struct {
	Items []struct {
		ID      string `json:"id"`
		Kind    string `json:"kind"`
		Title   string `json:"title"`
		Detail  string `json:"detail"`
		OrderID string `json:"orderId"`
		TableID string `json:"tableId"`
		Read    bool   `json:"read"`
		// PayNotificationID: pago de Fudia Pay de los avisos pay_detected.
		PayNotificationID string `json:"payNotificationId"`
	} `json:"items"`
	Unread int `json:"unread"`
}

// Campana del personal: los pedidos por QR, la cuenta, el llamado al mozo y
// la comanda lista avisan a quien debe actuar. Cada usuario ve solo las
// audiencias de sus permisos en su local y lleva su propia lectura.
func TestStaffNoticesEndToEnd(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	foreign := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()
	nonce := time.Now().UnixNano()
	t.Setenv("FUDIA_CONCIERGE_API_KEY", "concierge-test-key")
	t.Setenv("FUDIA_CONCIERGE_LEGACY_AUTH", "true") // estas pruebas usan la clave estática; la firma se prueba en concierge_signature_integration_test.go

	if _, err := pool.Exec(ctx, `
		INSERT INTO organization_modules(organization_id,module_key,active) VALUES($1,'whatsapp_bot',true)
		ON CONFLICT(organization_id,module_key) DO UPDATE SET active=true,updated_at=now()
	`, s.OrganizationID); err != nil {
		t.Fatal(err)
	}
	staff := func(name string, permissions ...string) scope {
		t.Helper()
		var userID string
		if err := pool.QueryRow(ctx, `
			WITH u AS (
			  INSERT INTO users(organization_id,email,full_name,password_hash) VALUES($1,$2,$3,'test') RETURNING id
			), ro AS (
			  INSERT INTO roles(organization_id,name,permissions,menu_access) VALUES($1,$3,$4,ARRAY['pedidos']) RETURNING id
			), ur AS (
			  INSERT INTO user_roles(user_id,role_id,location_id) SELECT u.id,ro.id,$5 FROM u,ro
			) SELECT id FROM u`, s.OrganizationID, fmt.Sprintf("%s-%d@example.test", strings.ToLower(name), nonce), name+" prueba", permissions, s.LocationID).Scan(&userID); err != nil {
			t.Fatal(err)
		}
		return scope{OrganizationID: s.OrganizationID, LocationID: s.LocationID, UserID: userID, Name: name}
	}
	waiter := staff("Mozo", "orders.read", "orders.manage", "tables.read")
	cashier := staff("Cajero", "orders.read", "cash.read", "cash.manage")
	cook := staff("Cocinero", "orders.read", "kitchen.manage")

	var product string
	if err := pool.QueryRow(ctx, `
		INSERT INTO products(organization_id,sku,name,price,active,product_type,quantity_control,service_destination)
		VALUES($1,$2,'Lomo saltado',30,true,'prepared','none','kitchen') RETURNING id
	`, s.OrganizationID, fmt.Sprintf("NTC-%d", nonce)).Scan(&product); err != nil {
		t.Fatal(err)
	}

	call := func(owner scope, method, target, body string, handler http.HandlerFunc, pathValues ...string) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest(method, target, bytes.NewReader([]byte(body)))
		for i := 0; i+1 < len(pathValues); i += 2 {
			r.SetPathValue(pathValues[i], pathValues[i+1])
		}
		r = r.WithContext(context.WithValue(r.Context(), scopeKey{}, owner))
		w := httptest.NewRecorder()
		handler(w, r)
		return w
	}
	feed := func(owner scope) noticeFeed {
		t.Helper()
		w := call(owner, "GET", "/v1/admin/notices", "", api.handlers.Notices.Feed)
		var out noticeFeed
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &out) != nil {
			t.Fatalf("feed: %d %s", w.Code, w.Body.String())
		}
		return out
	}
	kinds := func(f noticeFeed) map[string]int {
		out := map[string]int{}
		for _, item := range f.Items {
			out[item.Kind]++
		}
		return out
	}
	createTable := func(body string) (string, string) {
		t.Helper()
		w := call(s, "POST", "/v1/admin/tables", body, api.createTable)
		var out struct {
			ID      string `json:"id"`
			QrToken string `json:"qrToken"`
		}
		if w.Code != 201 || json.Unmarshal(w.Body.Bytes(), &out) != nil {
			t.Fatalf("create table: %d %s", w.Code, w.Body.String())
		}
		return out.ID, out.QrToken
	}
	concierge := func(token, path, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("POST", "/v1/integrations/concierge/"+token+path, strings.NewReader(body))
		req.Header.Set("X-Fudia-Concierge-Key", "concierge-test-key")
		rec := httptest.NewRecorder()
		api.Routes().ServeHTTP(rec, req)
		return rec
	}
	orderBody := func(name, conversation, requestID string, qty int) string {
		return fmt.Sprintf(`{"customerName":%q,"customerPhone":"51911111111","conversationId":%q,"requestId":%q,"items":[{"productId":%q,"qty":%d}]}`, name, conversation, requestID, product, qty)
	}

	tableName := fmt.Sprintf("Mesa NTC %d", nonce)
	tableID, tableToken := createTable(fmt.Sprintf(`{"name":%q,"seats":4}`, tableName))
	_, counterToken := createTable(fmt.Sprintf(`{"name":"Mostrador NTC %d","serviceType":"counter"}`, nonce))

	// Pedido por QR de mesa y su reintento: un solo aviso a los mozos.
	for range 2 {
		if rec := concierge(tableToken, "/orders", orderBody("Lucía", "ntc-table", "ntc-r1", 2)); rec.Code != 201 && rec.Code != 200 {
			t.Fatalf("table order: %d %s", rec.Code, rec.Body.String())
		}
	}
	got := feed(waiter)
	if len(got.Items) != 1 || got.Unread != 1 || got.Items[0].Kind != "table_order" || got.Items[0].TableID != tableID ||
		got.Items[0].Title != tableName+" · nuevo pedido" || got.Items[0].Detail != "2 productos · Lucía" {
		t.Fatalf("table order notice: %+v", got)
	}
	// Una ronda adicional es otro aviso.
	if rec := concierge(tableToken, "/orders", orderBody("Lucía", "ntc-table", "ntc-r2", 1)); rec.Code != 200 {
		t.Fatalf("second round: %d %s", rec.Code, rec.Body.String())
	}
	if got = feed(waiter); kinds(got)["table_order"] != 2 {
		t.Fatalf("each round notifies once: %+v", got)
	}
	if got = feed(cashier); kinds(got)["table_order"] != 0 {
		t.Fatalf("cashier must not see table orders: %+v", got)
	}

	// Venta por mostrador: avisa a caja, no a los mozos.
	rec := concierge(counterToken, "/orders", orderBody("Ana", "ntc-counter", "ntc-c1", 1))
	var counterOrder struct {
		ID   string `json:"id"`
		Code string `json:"code"`
	}
	if rec.Code != 201 || json.Unmarshal(rec.Body.Bytes(), &counterOrder) != nil {
		t.Fatalf("counter order: %d %s", rec.Code, rec.Body.String())
	}
	got = feed(cashier)
	if len(got.Items) != 1 || got.Items[0].Kind != "counter_order" || got.Items[0].OrderID != counterOrder.ID ||
		!strings.HasPrefix(got.Items[0].Title, "Nuevo pedido en Mostrador NTC") ||
		got.Items[0].Detail != counterOrder.Code+" · Ana · 1 producto · S/ 30.00" {
		t.Fatalf("counter order notice: %+v", got)
	}
	if kinds(feed(waiter))["counter_order"] != 0 {
		t.Fatal("waiters must not see counter orders")
	}

	// La cuenta avisa a mozos y caja; el reintento no duplica. El llamado al mozo solo a mozos.
	// Esta prueba de avisos parte de una cuenta ya entregada por el personal.
	if _, err := pool.Exec(ctx, `UPDATE orders SET channel='salon',status='entregado' WHERE organization_id=$1 AND location_id=$2 AND table_id=$3`, s.OrganizationID, s.LocationID, tableID); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE order_service_items SET status='entregado',delivered_by=$3,delivered_at=now() WHERE organization_id=$1 AND order_id IN (SELECT id FROM orders WHERE table_id=$2 AND organization_id=$1)`, s.OrganizationID, tableID, waiter.UserID); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if rec = concierge(tableToken, "/bill", `{"conversationId":"ntc-table","requestId":"ntc-bill-1"}`); rec.Code != 200 {
			t.Fatalf("bill: %d %s", rec.Code, rec.Body.String())
		}
	}
	if rec = concierge(tableToken, "/handoffs", `{"conversationId":"ntc-table","reason":"Necesito cubiertos"}`); rec.Code != 200 {
		t.Fatalf("handoff: %d %s", rec.Code, rec.Body.String())
	}
	waiterKinds, cashierKinds := kinds(feed(waiter)), kinds(feed(cashier))
	if waiterKinds["bill_requested"] != 1 || cashierKinds["bill_requested"] != 1 || waiterKinds["assistance_requested"] != 1 || cashierKinds["assistance_requested"] != 0 {
		t.Fatalf("bill/handoff audiences: waiter=%v cashier=%v", waiterKinds, cashierKinds)
	}

	// Caja envía la venta por mostrador guardada por el bot; luego Cocina la marca lista y avisa a mozos y caja.
	sendBotOrder(t, api, cashier, counterOrder.ID)
	w := call(cook, "GET", "/v1/admin/kitchen/tickets?destination=kitchen", "", api.listKitchenTickets)
	var kitchen struct {
		Items []struct {
			ID      string `json:"id"`
			OrderID string `json:"orderId"`
		} `json:"items"`
	}
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &kitchen) != nil {
		t.Fatalf("kitchen: %d %s", w.Code, w.Body.String())
	}
	ready := 0
	for _, ticket := range kitchen.Items {
		if ticket.OrderID != counterOrder.ID {
			continue
		}
		for _, status := range []string{"preparando", "listo"} {
			if w = call(cook, "PATCH", "/v1/admin/kitchen/tickets/"+ticket.ID+"/status", `{"status":"`+status+`"}`, api.updateKitchenTicketStatus, "id", ticket.ID); w.Code != 204 {
				t.Fatalf("kitchen %s: %d %s", status, w.Code, w.Body.String())
			}
		}
		ready++
	}
	if ready != 1 {
		t.Fatalf("counter ticket not found in kitchen: %+v", kitchen)
	}
	for _, owner := range []scope{waiter, cashier} {
		f := feed(owner)
		if kinds(f)["order_ready"] != 1 || f.Items[0].Title != "Pedido de Ana listo para entregar" || f.Items[0].Detail != "Cocina · "+counterOrder.Code {
			t.Fatalf("ready notice for %s: %+v", owner.Name, f)
		}
	}

	// Sin audiencias (cocina) o de otra empresa: campana vacía.
	for _, owner := range []scope{cook, foreign} {
		if f := feed(owner); len(f.Items) != 0 || f.Unread != 0 {
			t.Fatalf("%s must not see notices: %+v", owner.Name, f)
		}
	}

	// Lectura por usuario: leer un aviso compartido no lo marca para el otro.
	got = feed(waiter)
	before := got.Unread
	shared := got.Items[0].ID
	if w = call(waiter, "POST", "/v1/admin/notices/"+shared+"/read", "", api.handlers.Notices.MarkRead, "id", shared); w.Code != 204 {
		t.Fatalf("mark read: %d %s", w.Code, w.Body.String())
	}
	if got = feed(waiter); got.Unread != before-1 || !got.Items[0].Read {
		t.Fatalf("waiter read state: %+v", got)
	}
	if f := feed(cashier); f.Items[0].ID != shared || f.Items[0].Read {
		t.Fatalf("cashier keeps the shared notice unread: %+v", f)
	}
	// La comanda de mostrador ya está lista: su aviso de pedido nuevo salió de la campana de caja.
	var counterNotice string
	if err := pool.QueryRow(ctx, `SELECT id::text FROM staff_notices WHERE order_id=$1 AND kind='counter_order'`, counterOrder.ID).Scan(&counterNotice); err != nil {
		t.Fatalf("counter notice: %v", err)
	}
	if kinds(feed(cashier))["counter_order"] != 0 {
		t.Fatalf("attended counter order must leave the feed: %+v", feed(cashier))
	}
	// Un aviso que el usuario no ve (o de otra empresa) no existe para él.
	for _, owner := range []scope{waiter, foreign} {
		if w = call(owner, "POST", "/v1/admin/notices/"+counterNotice+"/read", "", api.handlers.Notices.MarkRead, "id", counterNotice); w.Code != 404 {
			t.Fatalf("%s must not read a hidden notice: %d %s", owner.Name, w.Code, w.Body.String())
		}
	}
	if w = call(waiter, "POST", "/v1/admin/notices/read", "", api.handlers.Notices.MarkAllRead); w.Code != 204 {
		t.Fatalf("mark all read: %d %s", w.Code, w.Body.String())
	}
	if got = feed(waiter); got.Unread != 0 || feed(cashier).Unread == 0 {
		t.Fatalf("mark all read is per user: waiter=%+v", got)
	}
}

// Llamar al mozo: sin pedido ni mozo asignado avisa a todos los mozos (y al leerlo
// uno de ellos el llamado queda atendido para los demás); con mozo asignado avisa
// solo a ese mozo, y si el usuario asignado no atiende salón vuelve a todos los mozos.
func TestAssistanceNoticeRoutesToAssignedWaiterAndClearsOnRead(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()
	nonce := time.Now().UnixNano()
	t.Setenv("FUDIA_CONCIERGE_API_KEY", "concierge-test-key")
	t.Setenv("FUDIA_CONCIERGE_LEGACY_AUTH", "true")

	if _, err := pool.Exec(ctx, `
		INSERT INTO organization_modules(organization_id,module_key,active) VALUES($1,'whatsapp_bot',true)
		ON CONFLICT(organization_id,module_key) DO UPDATE SET active=true,updated_at=now()
	`, s.OrganizationID); err != nil {
		t.Fatal(err)
	}
	staff := func(name string, permissions ...string) scope {
		t.Helper()
		var userID string
		if err := pool.QueryRow(ctx, `
			WITH u AS (
			  INSERT INTO users(organization_id,email,full_name,password_hash) VALUES($1,$2,$3,'test') RETURNING id
			), ro AS (
			  INSERT INTO roles(organization_id,name,permissions,menu_access) VALUES($1,$3,$4,ARRAY['pedidos']) RETURNING id
			), ur AS (
			  INSERT INTO user_roles(user_id,role_id,location_id) SELECT u.id,ro.id,$5 FROM u,ro
			) SELECT id FROM u`, s.OrganizationID, fmt.Sprintf("%s-assist-%d@example.test", strings.ToLower(name), nonce), name+" asistencia", permissions, s.LocationID).Scan(&userID); err != nil {
			t.Fatal(err)
		}
		return scope{OrganizationID: s.OrganizationID, LocationID: s.LocationID, UserID: userID, Name: name}
	}
	waiterA := staff("MozoA", "orders.read", "orders.manage", "tables.read")
	waiterB := staff("MozoB", "orders.read", "orders.manage", "tables.read")
	cashier := staff("CajeroA", "orders.read", "cash.read", "cash.manage")

	var product string
	if err := pool.QueryRow(ctx, `
		INSERT INTO products(organization_id,sku,name,price,active,product_type,quantity_control,service_destination)
		VALUES($1,$2,'Ceviche',35,true,'prepared','none','kitchen') RETURNING id
	`, s.OrganizationID, fmt.Sprintf("AST-%d", nonce)).Scan(&product); err != nil {
		t.Fatal(err)
	}

	call := func(owner scope, method, target, body string, handler http.HandlerFunc, pathValues ...string) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest(method, target, bytes.NewReader([]byte(body)))
		for i := 0; i+1 < len(pathValues); i += 2 {
			r.SetPathValue(pathValues[i], pathValues[i+1])
		}
		r = r.WithContext(context.WithValue(r.Context(), scopeKey{}, owner))
		w := httptest.NewRecorder()
		handler(w, r)
		return w
	}
	feed := func(owner scope) noticeFeed {
		t.Helper()
		w := call(owner, "GET", "/v1/admin/notices", "", api.handlers.Notices.Feed)
		var out noticeFeed
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &out) != nil {
			t.Fatalf("feed: %d %s", w.Code, w.Body.String())
		}
		return out
	}
	concierge := func(token, path, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("POST", "/v1/integrations/concierge/"+token+path, strings.NewReader(body))
		req.Header.Set("X-Fudia-Concierge-Key", "concierge-test-key")
		rec := httptest.NewRecorder()
		api.Routes().ServeHTTP(rec, req)
		return rec
	}
	assistanceItems := func(f noticeFeed) []string {
		ids := []string{}
		for _, item := range f.Items {
			if item.Kind == "assistance_requested" {
				ids = append(ids, item.ID)
			}
		}
		return ids
	}

	w := call(s, "POST", "/v1/admin/tables", fmt.Sprintf(`{"name":"Mesa AST %d","seats":4}`, nonce), api.createTable)
	var table struct {
		ID      string `json:"id"`
		QrToken string `json:"qrToken"`
	}
	if w.Code != 201 || json.Unmarshal(w.Body.Bytes(), &table) != nil {
		t.Fatalf("create table: %d %s", w.Code, w.Body.String())
	}

	// 1. Mesa sin pedido: ambos mozos reciben el llamado; caja no.
	if rec := concierge(table.QrToken, "/handoffs", `{"conversationId":"ast-conv-1","reason":"Necesito agua"}`); rec.Code != 200 {
		t.Fatalf("handoff without order: %d %s", rec.Code, rec.Body.String())
	}
	aIDs, bIDs := assistanceItems(feed(waiterA)), assistanceItems(feed(waiterB))
	if len(aIDs) != 1 || len(bIDs) != 1 || len(assistanceItems(feed(cashier))) != 0 {
		t.Fatalf("unassigned assistance audiences: a=%v b=%v cashier=%v", aIDs, bIDs, assistanceItems(feed(cashier)))
	}

	// Mozo A lee el aviso -> el handoff se resuelve y sale de la campana de Mozo B.
	if w = call(waiterA, "POST", "/v1/admin/notices/"+aIDs[0]+"/read", "", api.handlers.Notices.MarkRead, "id", aIDs[0]); w.Code != 204 {
		t.Fatalf("mark read assistance: %d %s", w.Code, w.Body.String())
	}
	var handoffStatus string
	if err := pool.QueryRow(ctx, `SELECT status FROM concierge_handoffs WHERE organization_id=$1 AND table_id=$2 ORDER BY requested_at DESC LIMIT 1`, s.OrganizationID, table.ID).Scan(&handoffStatus); err != nil || handoffStatus != "resolved" {
		t.Fatalf("handoff must resolve on read: status=%q err=%v", handoffStatus, err)
	}
	if len(assistanceItems(feed(waiterB))) != 0 {
		t.Fatalf("resolved shared assistance must leave waiterB feed: %+v", feed(waiterB))
	}

	// 2. Mesa con pedido enviado por Mozo A -> el siguiente llamado solo le llega a Mozo A.
	orderBody := fmt.Sprintf(`{"customerName":"Sofía","customerPhone":"51922222222","conversationId":"ast-conv-1","requestId":"ast-r1","items":[{"productId":%q,"qty":1}]}`, product)
	orderRec := concierge(table.QrToken, "/orders", orderBody)
	var created struct {
		ID string `json:"id"`
	}
	if (orderRec.Code != 201 && orderRec.Code != 200) || json.Unmarshal(orderRec.Body.Bytes(), &created) != nil {
		t.Fatalf("table order: %d %s", orderRec.Code, orderRec.Body.String())
	}
	sendBotOrder(t, api, waiterA, created.ID)

	if rec := concierge(table.QrToken, "/handoffs", `{"conversationId":"ast-conv-1","reason":"Servilletas por favor"}`); rec.Code != 200 {
		t.Fatalf("handoff with assigned waiter: %d %s", rec.Code, rec.Body.String())
	}
	aIDs, bIDs = assistanceItems(feed(waiterA)), assistanceItems(feed(waiterB))
	if len(aIDs) != 1 || len(bIDs) != 0 {
		t.Fatalf("assigned waiter must be sole recipient: a=%v b=%v", aIDs, bIDs)
	}
	if w = call(waiterB, "POST", "/v1/admin/notices/"+aIDs[0]+"/read", "", api.handlers.Notices.MarkRead, "id", aIDs[0]); w.Code != 404 {
		t.Fatalf("other waiter must not read targeted notice: %d %s", w.Code, w.Body.String())
	}
	if w = call(waiterA, "POST", "/v1/admin/notices/"+aIDs[0]+"/read", "", api.handlers.Notices.MarkRead, "id", aIDs[0]); w.Code != 204 {
		t.Fatalf("assigned waiter mark read: %d %s", w.Code, w.Body.String())
	}

	// 3. Si el usuario asignado al pedido no atiende salón (p. ej. cajero), el aviso cae a todos los mozos.
	if _, err := pool.Exec(ctx, `UPDATE orders SET waiter_id=$1 WHERE id=$2 AND organization_id=$3`, cashier.UserID, created.ID, s.OrganizationID); err != nil {
		t.Fatal(err)
	}
	if rec := concierge(table.QrToken, "/handoffs", `{"conversationId":"ast-conv-1","reason":"Ayuda en mesa"}`); rec.Code != 200 {
		t.Fatalf("handoff fallback: %d %s", rec.Code, rec.Body.String())
	}
	aIDs, bIDs = assistanceItems(feed(waiterA)), assistanceItems(feed(waiterB))
	if len(aIDs) != 1 || len(bIDs) != 1 {
		t.Fatalf("fallback to all waiters when assigned user lacks tables.read: a=%v b=%v", aIDs, bIDs)
	}
}
