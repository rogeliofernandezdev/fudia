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

	"github.com/foods-platform/foods-backend/internal/platform/idempotency"
)

// Delivery Fudia: con la empresa activada, cuando cocina inicia la preparación el
// pedido se ofrece a la vez a todas las centrales activas; la primera que
// acepta se lo queda y las demás reciben «taken». Si todas rechazan o vencen, queda
// sin asignar con aviso a caja; «Reintentar» abre otra vuelta; la central que
// acepta recibe «listo para recoger» y «Recoger» lo pone en camino.
func TestDeliveryFudiaPartnerCascade(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()
	if _, err := pool.Exec(ctx, `UPDATE locations SET district_code='150101' WHERE id=$1`, s.LocationID); err != nil {
		t.Fatal(err)
	}
	// Teléfonos únicos por ejecución: 51 + 9 + 8 dígitos del nonce + índice.
	prefix := fmt.Sprintf("519%08d", time.Now().UnixNano()%100000000)
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM organization_delivery_settings WHERE organization_id=$1`, s.OrganizationID)
		_, _ = pool.Exec(context.Background(), `DELETE FROM delivery_dispatches WHERE organization_id=$1`, s.OrganizationID)
		_, _ = pool.Exec(context.Background(), `DELETE FROM delivery_partners WHERE whatsapp_phone LIKE $1`, prefix+"%")
	})
	d := api.handlers.Delivery
	call := func(handler func(http.ResponseWriter, *http.Request), method, body, id string, subject scope) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, "/", bytes.NewReader([]byte(body)))
		if id != "" {
			req.SetPathValue("id", id)
		}
		req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, subject))
		rec := httptest.NewRecorder()
		handler(rec, req)
		return rec
	}
	decode := func(rec *httptest.ResponseRecorder, out any) {
		t.Helper()
		if err := json.Unmarshal(rec.Body.Bytes(), out); err != nil {
			t.Fatalf("decode %s: %v", rec.Body.String(), err)
		}
	}
	phone := func(i int) string { return fmt.Sprintf("%s%d", prefix, i) }
	partner := func(name, number string) string {
		rec := call(d.CreatePartner, "POST", fmt.Sprintf(`{"name":%q,"whatsappPhone":"+%s"}`, name, number), "", s)
		if rec.Code != 201 {
			t.Fatalf("create partner: %d %s", rec.Code, rec.Body.String())
		}
		var out struct{ ID, WhatsappPhone string }
		decode(rec, &out)
		if out.WhatsappPhone != number {
			t.Fatalf("phone not normalized: %s", out.WhatsappPhone)
		}
		return out.ID
	}
	first, second := partner("Central Norte", phone(1)), partner("Central Sur", phone(2))
	if rec := call(d.CreatePartner, "POST", fmt.Sprintf(`{"name":"Copia","whatsappPhone":%q}`, phone(1)), "", s); rec.Code != 409 {
		t.Fatalf("duplicate phone: %d %s", rec.Code, rec.Body.String())
	}
	// El orden es global: la base de prueba solo conserva activas las centrales de esta ejecución.
	if _, err := pool.Exec(ctx, `UPDATE delivery_partners SET active=false WHERE whatsapp_phone NOT LIKE $1`, prefix+"%"); err != nil {
		t.Fatal(err)
	}
	all := call(d.ListPartners, "GET", "", "", s)
	var listed struct{ Items []struct{ ID string } }
	decode(all, &listed)
	order := []string{first, second}
	for _, item := range listed.Items {
		if item.ID != first && item.ID != second {
			order = append(order, item.ID)
		}
	}
	orderBody, _ := json.Marshal(map[string][]string{"partnerIds": order})
	if rec := call(d.ReorderPartners, "PUT", `{"partnerIds":[]}`, "", s); rec.Code != 400 {
		t.Fatalf("empty order: %d %s", rec.Code, rec.Body.String())
	}
	if rec := call(d.ReorderPartners, "PUT", fmt.Sprintf(`{"partnerIds":[%q]}`, first), "", s); rec.Code != 409 {
		t.Fatalf("partial order: %d %s", rec.Code, rec.Body.String())
	}
	if rec := call(d.ReorderPartners, "PUT", string(orderBody), "", s); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"priority":2`) {
		t.Fatalf("reorder: %d %s", rec.Code, rec.Body.String())
	}
	if rec := call(d.OrganizationDelivery, "GET", "", s.OrganizationID, s); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"enabled":false`) {
		t.Fatalf("delivery off by default: %d %s", rec.Code, rec.Body.String())
	}
	if rec := call(d.SetOrganizationDelivery, "PUT", `{"enabled":true}`, s.OrganizationID, s); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"enabled":true`) {
		t.Fatalf("enable delivery: %d %s", rec.Code, rec.Body.String())
	}

	var productID string
	if err := pool.QueryRow(ctx, `INSERT INTO products(organization_id,sku,name,price,active,product_type,quantity_control) VALUES($1,'FUDIA-DELIVERY','Lomo saltado',30,true,'prepared','none') RETURNING id`, s.OrganizationID).Scan(&productID); err != nil {
		t.Fatal(err)
	}
	createOrder := func() string {
		body := fmt.Sprintf(`{"channel":"delivery","customerName":"Ana","customerPhone":"999123456","address":"Av. Perú 100","reference":"Puerta azul","deliveryFee":5,"sendToKitchen":true,"items":[{"productId":%q,"qty":2,"note":"Sin ají"}]}`, productID)
		req := httptest.NewRequest("POST", "/v1/admin/orders", bytes.NewReader([]byte(body)))
		req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, s))
		rec := httptest.NewRecorder()
		api.createOrder(rec, req)
		if rec.Code != 201 {
			t.Fatalf("create delivery: %d %s", rec.Code, rec.Body.String())
		}
		var out struct{ ID string }
		decode(rec, &out)
		return out.ID
	}
	cook := func(id, status string) {
		t.Helper()
		if rec := call(api.updateKitchenTicketStatus, "PATCH", fmt.Sprintf(`{"status":%q}`, status), id, s); rec.Code != 204 {
			t.Fatalf("kitchen %s: %d %s", status, rec.Code, rec.Body.String())
		}
	}
	// prepare crea el pedido y cocina inicia la preparación: recién ahí se ofrece.
	prepare := func() string {
		t.Helper()
		id := createOrder()
		cook(id, "preparando")
		return id
	}
	type message struct {
		ID, Kind, PartnerName, PartnerPhone, ActionToken, OrderCode, Total string
		ExpiresInSeconds                                                   int
		Items                                                              []struct {
			Quantity float64
			Name     string
			Note     string
		}
	}
	claim := func() []message {
		rec := call(d.ClaimMessages, "GET", "", "", scope{})
		if rec.Code != 200 {
			t.Fatalf("claim: %d %s", rec.Code, rec.Body.String())
		}
		var out struct{ Items []message }
		decode(rec, &out)
		mine := []message{}
		for _, m := range out.Items {
			if strings.HasPrefix(m.PartnerPhone, prefix) {
				mine = append(mine, m)
				if done := call(d.MarkMessageDispatched, "POST", "", m.ID, scope{}); done.Code != 204 {
					t.Fatalf("dispatched: %d %s", done.Code, done.Body.String())
				}
			}
		}
		return mine
	}
	byPhone := func(messages []message, number string) message {
		t.Helper()
		for _, m := range messages {
			if m.PartnerPhone == number {
				return m
			}
		}
		t.Fatalf("no message for %s: %#v", number, messages)
		return message{}
	}
	act := func(action, token, from string) string {
		rec := call(d.PartnerAction, "POST", fmt.Sprintf(`{"action":%q,"token":%q,"phone":%q}`, action, token, from), "", scope{})
		if rec.Code != 200 {
			t.Fatalf("%s: %d %s", action, rec.Code, rec.Body.String())
		}
		var out struct{ Outcome string }
		decode(rec, &out)
		return out.Outcome
	}
	dispatchStatus := func(orderID string) string {
		var status string
		if err := pool.QueryRow(ctx, `SELECT status FROM delivery_dispatches WHERE order_id=$1`, orderID).Scan(&status); err != nil {
			t.Fatalf("dispatch of %s: %v", orderID, err)
		}
		return status
	}
	orderStatus := func(orderID string) string {
		var status string
		if err := pool.QueryRow(ctx, `SELECT status FROM orders WHERE id=$1`, orderID).Scan(&status); err != nil {
			t.Fatal(err)
		}
		return status
	}

	orderID := createOrder()
	// Confirmado en caja todavía no se ofrece: espera a que cocina inicie.
	if early := claim(); len(early) != 0 {
		t.Fatalf("offered before preparation: %#v", early)
	}
	cook(orderID, "preparando")
	offers := claim()
	if len(offers) != 2 {
		t.Fatalf("offer to every central: %#v", offers)
	}
	for _, m := range offers {
		if m.Kind != "offer" || m.ExpiresInSeconds != 180 || m.Total != "65.00" || len(m.Items) != 1 || m.Items[0].Note != "Sin ají" {
			t.Fatalf("offer: %#v", m)
		}
	}
	firstToken := byPhone(offers, phone(1)).ActionToken
	secondToken := byPhone(offers, phone(2)).ActionToken
	if got := act("reject", firstToken, phone(2)); got != "not_found" {
		t.Fatalf("another phone answered: %s", got)
	}
	if got := act("reject", firstToken, "+"+phone(1)); got != "rejected" {
		t.Fatalf("reject: %s", got)
	}
	// La otra central ya tenía su oferta: un rechazo no envía nada nuevo.
	if more := claim(); len(more) != 0 {
		t.Fatalf("reject must not resend: %#v", more)
	}
	if got := act("accept", firstToken, phone(1)); got != "taken" {
		t.Fatalf("late accept after reject: %s", got)
	}
	// La 2.ª central no responde en 3 minutos: sin más centrales, queda sin asignar.
	if _, err := pool.Exec(ctx, `UPDATE delivery_dispatch_offers SET expires_at=now()-interval '1 second' WHERE action_token=$1`, secondToken); err != nil {
		t.Fatal(err)
	}
	if err := api.dispatcher.Sweep(ctx); err != nil {
		t.Fatal(err)
	}
	if got := dispatchStatus(orderID); got != "unassigned" {
		t.Fatalf("after expiry: %s", got)
	}
	for _, status := range []string{"en_camino", "entregado"} {
		rec := call(api.updateOrderStatus, "PATCH", fmt.Sprintf(`{"status":%q}`, status), orderID, s)
		if rec.Code != 409 || !strings.Contains(rec.Body.String(), "delivery_handled_by_partner") {
			t.Fatalf("cashier must resolve unassigned dispatch before %s: %d %s", status, rec.Code, rec.Body.String())
		}
	}
	unassignedNotices := func(orderID string) int {
		t.Helper()
		var notices int
		if err := pool.QueryRow(ctx, `SELECT count(*) FROM staff_notices WHERE order_id=$1 AND kind='delivery_unassigned'`, orderID).Scan(&notices); err != nil {
			t.Fatal(err)
		}
		return notices
	}
	if n := unassignedNotices(orderID); n != 0 {
		t.Fatalf("no restaurant notice while automatic retries remain: %d", n)
	}
	if got := act("accept", secondToken, phone(2)); got != "expired" {
		t.Fatalf("accept after expiry: %s", got)
	}
	round := func(orderID string) int {
		t.Helper()
		var n int
		if err := pool.QueryRow(ctx, `SELECT round FROM delivery_dispatches WHERE order_id=$1`, orderID).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	// Reintento automático: antes de AutoRetryInterval el barrido espera.
	if err := api.dispatcher.Sweep(ctx); err != nil {
		t.Fatal(err)
	}
	if dispatchStatus(orderID) != "unassigned" || round(orderID) != 1 {
		t.Fatalf("retried before the interval: %s %d", dispatchStatus(orderID), round(orderID))
	}
	autoRetry := func(orderID string) {
		t.Helper()
		if _, err := pool.Exec(ctx, `UPDATE delivery_dispatches SET updated_at=now()-interval '3 minutes' WHERE order_id=$1`, orderID); err != nil {
			t.Fatal(err)
		}
		if err := api.dispatcher.Sweep(ctx); err != nil {
			t.Fatal(err)
		}
	}
	autoRetry(orderID)
	if dispatchStatus(orderID) != "searching" || round(orderID) != 2 {
		t.Fatalf("automatic retry: %s %d", dispatchStatus(orderID), round(orderID))
	}
	offers = claim()
	if len(offers) != 2 {
		t.Fatalf("retry offer: %#v", offers)
	}
	acceptedToken := byPhone(offers, phone(1)).ActionToken
	if got := act("accept", acceptedToken, phone(1)); got != "accepted" {
		t.Fatalf("accept: %s", got)
	}
	// Aceptación exclusiva: la segunda central ya no puede tomarlo.
	if got := act("accept", byPhone(offers, phone(2)).ActionToken, phone(2)); got != "taken" {
		t.Fatalf("second central accepted too: %s", got)
	}
	if got := act("accept", acceptedToken, phone(1)); got != "already_accepted" {
		t.Fatalf("double accept: %s", got)
	}
	money := func(orderID string) (total, fee string) {
		if err := pool.QueryRow(ctx, `SELECT total::text,delivery_fee::text FROM orders WHERE id=$1`, orderID).Scan(&total, &fee); err != nil {
			t.Fatal(err)
		}
		return total, fee
	}
	// La central paga al local solo el pedido: el envío sale del total del restaurante.
	if total, fee := money(orderID); total != "60.00" || fee != "0.00" {
		t.Fatalf("fee must move to the central: total %s fee %s", total, fee)
	}
	if got := act("pickup", acceptedToken, phone(1)); got != "not_ready" {
		t.Fatalf("pickup before kitchen: %s", got)
	}
	var detail struct{ DeliveryDispatchStatus, DeliveryPartnerName, DeliveryPartnerFee, Total, RemainingAmount string }
	getReq := httptest.NewRequest("GET", "/v1/admin/orders/"+orderID, nil)
	getReq.SetPathValue("id", orderID)
	getReq = getReq.WithContext(context.WithValue(getReq.Context(), scopeKey{}, s))
	getRec := httptest.NewRecorder()
	api.getOrder(getRec, getReq)
	decode(getRec, &detail)
	if detail.DeliveryDispatchStatus != "accepted" || detail.DeliveryPartnerName != "Central Norte" ||
		detail.DeliveryPartnerFee != "5.00" || detail.Total != "60.00" {
		t.Fatalf("order read model: %#v", detail)
	}

	cook(orderID, "listo")
	ready := claim()
	if len(ready) != 1 || ready[0].Kind != "ready" || ready[0].ActionToken != acceptedToken || ready[0].ExpiresInSeconds != 0 || ready[0].Total != "65.00" {
		t.Fatalf("ready message: %#v", ready)
	}
	if got := act("pickup", acceptedToken, phone(1)); got != "payment_pending" {
		t.Fatalf("pickup before cashier confirms: %s", got)
	}
	grantCashManagementForPaymentTest(t, api, s)
	var registerID string
	if err := pool.QueryRow(ctx, `INSERT INTO cash_registers(organization_id,location_id,name,created_by) VALUES($1,$2,'Caja de centrales',$3) RETURNING id`, s.OrganizationID, s.LocationID, s.UserID).Scan(&registerID); err != nil {
		t.Fatal(err)
	}
	if rec := call(api.openCashShift, "POST", fmt.Sprintf(`{"cashRegisterId":%q,"openingAmount":0}`, registerID), "", s); rec.Code != 201 {
		t.Fatalf("cash shift: %d %s", rec.Code, rec.Body.String())
	}
	pay := func(id string) {
		t.Helper()
		if rec := call(api.createPayment, "POST", fmt.Sprintf(`{"orderId":%q,"method":"card","amount":60}`, id), "", s); rec.Code != 201 {
			t.Fatalf("cashier payment: %d %s", rec.Code, rec.Body.String())
		}
	}
	pay(orderID)
	if got := act("pickup", acceptedToken, phone(1)); got != "picked_up" {
		t.Fatalf("pickup: %s", got)
	}
	if got := act("pickup", acceptedToken, phone(1)); got != "picked_up" {
		t.Fatalf("double pickup: %s", got)
	}
	if dispatchStatus(orderID) != "picked_up" || orderStatus(orderID) != "en_camino" {
		t.Fatalf("after pickup: %s %s", dispatchStatus(orderID), orderStatus(orderID))
	}
	history := call(d.OrderDispatch, "GET", "", orderID, s)
	if history.Code != 200 || strings.Count(history.Body.String(), `"partnerName"`) != 5 {
		t.Fatalf("history: %d %s", history.Code, history.Body.String())
	}

	// Delivery propio: el local retira la oferta y la central ya no la recibe.
	ownID := createOrder()
	if own := call(d.UseOwnDelivery, "POST", "", ownID, s); own.Code != 200 || !strings.Contains(own.Body.String(), `"status":"own"`) {
		t.Fatalf("use own: %d %s", own.Code, own.Body.String())
	}
	if late := claim(); len(late) != 0 {
		t.Fatalf("withdrawn offer still sent: %#v", late)
	}

	// Aceptado por una central: el local ya no puede usar su delivery propio;
	// el reparto lo coordina Fudia y la central no recibe cancelación.
	acceptedID := prepare()
	offers = claim()
	if len(offers) != 2 || act("accept", byPhone(offers, phone(1)).ActionToken, phone(1)) != "accepted" {
		t.Fatalf("accept before own: %#v", offers)
	}
	if own := call(d.UseOwnDelivery, "POST", "", acceptedID, s); own.Code != 409 || !strings.Contains(own.Body.String(), "delivery_already_accepted") {
		t.Fatalf("own after accept: %d %s", own.Code, own.Body.String())
	}
	if total, fee := money(acceptedID); total != "60.00" || fee != "0.00" || dispatchStatus(acceptedID) != "accepted" {
		t.Fatalf("accepted order changed: %s %s %s", total, fee, dispatchStatus(acceptedID))
	}
	if notice := claim(); len(notice) != 0 {
		t.Fatalf("central must not be cancelled: %#v", notice)
	}
	call(api.updateOrderStatus, "PATCH", `{"status":"cancelado"}`, acceptedID, s)
	claim()

	t.Run("automatic_retries_then_restaurant_notice", func(t *testing.T) {
		id := prepare()
		expireAll := func() {
			t.Helper()
			if len(claim()) != 2 {
				t.Fatal("each round offers every central")
			}
			if _, err := pool.Exec(ctx, `UPDATE delivery_dispatch_offers f SET expires_at=now()-interval '1 second' FROM delivery_dispatches d WHERE f.dispatch_id=d.id AND d.order_id=$1 AND f.status='pending'`, id); err != nil {
				t.Fatal(err)
			}
			if err := api.dispatcher.Sweep(ctx); err != nil {
				t.Fatal(err)
			}
			if dispatchStatus(id) != "unassigned" {
				t.Fatalf("round %d must end unassigned: %s", round(id), dispatchStatus(id))
			}
		}
		for want := 1; want <= 3; want++ {
			if want > 1 {
				autoRetry(id)
			}
			if round(id) != want {
				t.Fatalf("round: %d, want %d", round(id), want)
			}
			expireAll()
			if n, notify := unassignedNotices(id), want == 3; (n == 1) != notify || n > 1 {
				t.Fatalf("round %d notices: %d", want, n)
			}
		}
		// Agotadas las vueltas, el barrido ya no reintenta: decide el local.
		if _, err := pool.Exec(ctx, `UPDATE delivery_dispatches SET updated_at=now()-interval '3 minutes' WHERE order_id=$1`, id); err != nil {
			t.Fatal(err)
		}
		if err := api.dispatcher.Sweep(ctx); err != nil {
			t.Fatal(err)
		}
		if dispatchStatus(id) != "unassigned" || round(id) != 3 || len(claim()) != 0 {
			t.Fatalf("retried after the last round: %s %d", dispatchStatus(id), round(id))
		}
		// Platform retries by hand; repeating the click with the same key opens one round.
		retried := call(func(w http.ResponseWriter, r *http.Request) {
			d.RetryDispatch(w, r.WithContext(idempotency.WithKey(r.Context(), "dispatch-retry-key")))
		}, "POST", "", id, s)
		replayed := call(func(w http.ResponseWriter, r *http.Request) {
			d.RetryDispatch(w, r.WithContext(idempotency.WithKey(r.Context(), "dispatch-retry-key")))
		}, "POST", "", id, s)
		if retried.Code != 200 || replayed.Body.String() != retried.Body.String() || round(id) != 4 {
			t.Fatalf("keyed manual retry: %d %s / %s round %d", retried.Code, retried.Body.String(), replayed.Body.String(), round(id))
		}
		expireAll()
		if own := call(d.UseOwnDelivery, "POST", "", id, s); own.Code != 200 || dispatchStatus(id) != "own" {
			t.Fatalf("own after rounds: %d %s", own.Code, own.Body.String())
		}
	})

	t.Run("stale_buttons_cannot_take_reassigned_order", func(t *testing.T) {
		backID := prepare()
		first := claim()
		if len(first) != 2 {
			t.Fatalf("offer: %#v", first)
		}
		oldToken := byPhone(first, phone(1)).ActionToken
		if _, err := pool.Exec(ctx, `UPDATE delivery_dispatch_offers f SET expires_at=now()-interval '1 second' FROM delivery_dispatches d WHERE f.dispatch_id=d.id AND d.order_id=$1`, backID); err != nil {
			t.Fatal(err)
		}
		if err := api.dispatcher.Sweep(ctx); err != nil {
			t.Fatal(err)
		}
		autoRetry(backID)
		if got := act("accept", oldToken, phone(1)); got != "taken" {
			t.Fatalf("old acceptance after a new round: %s", got)
		}
		next := claim()
		if len(next) != 2 {
			t.Fatalf("retry: %#v", next)
		}
		act("reject", byPhone(next, phone(1)).ActionToken, phone(1))
		current := byPhone(next, phone(2))
		if got := act("accept", current.ActionToken, phone(2)); got != "accepted" {
			t.Fatal(got)
		}
		cook(backID, "listo")
		claim()
		if got := act("pickup", oldToken, phone(1)); got != "taken" {
			t.Fatalf("old central picked up: %s", got)
		}
		if orderStatus(backID) != "listo" || dispatchStatus(backID) != "accepted" {
			t.Fatal("stale button changed order")
		}
		pay(backID)
		if got := act("pickup", current.ActionToken, phone(2)); got != "picked_up" {
			t.Fatalf("current central: %s", got)
		}
	})

	t.Run("failed_fee_transfer_rolls_back_acceptance", func(t *testing.T) {
		id := prepare()
		messages := claim()
		if len(messages) != 2 {
			t.Fatalf("offer: %#v", messages)
		}
		token := byPhone(messages, phone(1)).ActionToken
		_, err := pool.Exec(ctx, fmt.Sprintf(`CREATE FUNCTION delivery_fee_review_failure() RETURNS trigger LANGUAGE plpgsql AS $test$ BEGIN IF NEW.id='%s'::uuid AND OLD.delivery_fee>0 AND NEW.delivery_fee=0 THEN RAISE EXCEPTION 'simulated fee failure'; END IF; RETURN NEW; END $test$;
   CREATE TRIGGER delivery_fee_review_failure BEFORE UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION delivery_fee_review_failure();`, id))
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() {
			_, _ = pool.Exec(context.Background(), `DROP TRIGGER IF EXISTS delivery_fee_review_failure ON orders; DROP FUNCTION IF EXISTS delivery_fee_review_failure();`)
		})
		rec := call(d.PartnerAction, "POST", fmt.Sprintf(`{"action":"accept","token":%q,"phone":%q}`, token, phone(1)), "", scope{})
		if rec.Code != 503 {
			t.Fatalf("failed money transfer accepted: %d %s", rec.Code, rec.Body.String())
		}
		var feeReleased bool
		var offerStatus string
		if err := pool.QueryRow(ctx, `SELECT d.fee_released,f.status FROM delivery_dispatches d JOIN delivery_dispatch_offers f ON f.dispatch_id=d.id WHERE d.order_id=$1 AND f.action_token=$2`, id, token).Scan(&feeReleased, &offerStatus); err != nil {
			t.Fatal(err)
		}
		total, fee := money(id)
		if dispatchStatus(id) != "searching" || offerStatus != "pending" || feeReleased || total != "65.00" || fee != "5.00" {
			t.Fatalf("non-atomic acceptance: %s %s %v %s %s", dispatchStatus(id), offerStatus, feeReleased, total, fee)
		}
		call(d.UseOwnDelivery, "POST", "", id, s)
	})

	t.Run("paid_orders_are_not_assigned_or_discounted", func(t *testing.T) {
		for _, amount := range []int{10, 65} {
			id := prepare()
			messages := claim()
			if len(messages) != 2 {
				t.Fatalf("offer: %#v", messages)
			}
			cook(id, "listo")
			if rec := call(api.createPayment, "POST", fmt.Sprintf(`{"orderId":%q,"method":"card","amount":%d}`, id, amount), "", s); rec.Code != 201 {
				t.Fatal(rec.Body.String())
			}
			if got := act("accept", byPhone(messages, phone(1)).ActionToken, phone(1)); got != "payment_conflict" {
				t.Fatalf("paid acceptance: %s", got)
			}
			total, fee := money(id)
			var released bool
			if err := pool.QueryRow(ctx, `SELECT fee_released FROM delivery_dispatches WHERE order_id=$1`, id).Scan(&released); err != nil {
				t.Fatal(err)
			}
			if total != "65.00" || fee != "5.00" || released || dispatchStatus(id) != "own" {
				t.Fatalf("money diverged: total=%s fee=%s released=%v dispatch=%s", total, fee, released, dispatchStatus(id))
			}
			if messages := claim(); len(messages) != 0 {
				t.Fatalf("paid order still offered: %#v", messages)
			}
			if rec := call(d.RetryDispatch, "POST", "", id, s); rec.Code != 409 {
				t.Fatalf("retry paid order: %d", rec.Code)
			}
		}
	})
	updatePartner := func(id string, active bool, codes string) {
		number := phone(1)
		name := "Central Norte"
		if id == second {
			number = phone(2)
			name = "Central Sur"
		}
		rec := call(d.UpdatePartner, "PATCH", fmt.Sprintf(`{"name":%q,"whatsappPhone":%q,"active":%t,"coverageCodes":%s}`, name, number, active, codes), id, s)
		if rec.Code != 200 {
			t.Fatalf("update: %d %s", rec.Code, rec.Body.String())
		}
	}
	t.Run("deactivation_withdraws_pending_offer", func(t *testing.T) {
		id := prepare()
		var old string
		if err := pool.QueryRow(ctx, `SELECT f.action_token::text FROM delivery_dispatch_offers f JOIN delivery_dispatches d ON d.id=f.dispatch_id WHERE d.order_id=$1 AND f.status='pending' AND f.partner_id=$2`, id, first).Scan(&old); err != nil {
			t.Fatal(err)
		}
		updatePartner(first, false, `["150101"]`)
		messages := claim()
		if len(messages) != 1 || messages[0].PartnerPhone != phone(2) {
			t.Fatalf("inactive central still receives order: %#v", messages)
		}
		if got := act("accept", old, phone(1)); got != "taken" {
			t.Fatalf("inactive button: %s", got)
		}
		call(d.UseOwnDelivery, "POST", "", id, s)
		claim()
		updatePartner(first, true, `["150101"]`)
	})
	t.Run("all_active_partners_receive_orders_without_district_filter", func(t *testing.T) {
		// Existing coverage rows remain historical and do not limit delivery.
		if _, err := pool.Exec(ctx, `INSERT INTO delivery_partner_coverage(partner_id,area_code) VALUES ($1,'160101'),($2,'150102')`, first, second); err != nil {
			t.Fatal(err)
		}
		updatePartner(first, true, `["15","999999"]`) // ignored legacy input
		updatePartner(second, true, `[]`)
		var historical string
		if err := pool.QueryRow(ctx, `SELECT area_code FROM delivery_partner_coverage WHERE partner_id=$1`, first).Scan(&historical); err != nil || historical != "160101" {
			t.Fatalf("historical coverage changed: %s %v", historical, err)
		}
		for _, district := range []any{"150101", nil} {
			if _, err := pool.Exec(ctx, `UPDATE locations SET district_code=$2 WHERE id=$1`, s.LocationID, district); err != nil {
				t.Fatal(err)
			}
			id := prepare()
			messages := claim()
			if dispatchStatus(id) != "searching" || len(messages) != 2 {
				t.Fatalf("all active partners must receive orders (district %v): %#v", district, messages)
			}
			byPhone(messages, phone(1))
			byPhone(messages, phone(2))
			call(d.UseOwnDelivery, "POST", "", id, s)
		}
		if _, err := pool.Exec(ctx, `UPDATE locations SET district_code='150101' WHERE id=$1`, s.LocationID); err != nil {
			t.Fatal(err)
		}
	})
	t.Run("simultaneous_acceptance_has_one_winner", func(t *testing.T) {
		id := prepare()
		messages := claim()
		if len(messages) != 2 {
			t.Fatalf("offers: %#v", messages)
		}
		start := make(chan struct{})
		results := make(chan *httptest.ResponseRecorder, 2)
		for _, number := range []string{phone(1), phone(2)} {
			token := byPhone(messages, number).ActionToken
			go func() {
				<-start
				results <- call(d.PartnerAction, "POST", fmt.Sprintf(`{"action":"accept","token":%q,"phone":%q}`, token, number), "", scope{})
			}()
		}
		close(start)
		outcomes := map[string]int{}
		for range 2 {
			rec := <-results
			if rec.Code != 200 {
				t.Fatalf("concurrent acceptance: %d %s", rec.Code, rec.Body.String())
			}
			var result struct{ Outcome string }
			decode(rec, &result)
			outcomes[result.Outcome]++
		}
		if outcomes["accepted"] != 1 || outcomes["taken"] != 1 {
			t.Fatalf("exclusive winner: %#v", outcomes)
		}
		var accepted int
		if err := pool.QueryRow(ctx, `SELECT count(*) FROM delivery_dispatch_offers f JOIN delivery_dispatches d ON d.id=f.dispatch_id WHERE d.order_id=$1 AND f.status='accepted' AND f.partner_id=d.accepted_partner_id`, id).Scan(&accepted); err != nil || accepted != 1 {
			t.Fatalf("persisted winner: %d %v", accepted, err)
		}
		if total, fee := money(id); total != "60.00" || fee != "0.00" {
			t.Fatalf("delivery fee transferred more than once: %s %s", total, fee)
		}
	})

	// Preparado y en manos de una central: nadie puede cancelarlo.
	cancelID := prepare()
	offers = claim()
	if len(offers) != 2 || act("accept", byPhone(offers, phone(1)).ActionToken, phone(1)) != "accepted" {
		t.Fatalf("accept before cancel: %#v", offers)
	}
	cook(cancelID, "listo")
	claim()
	rec := call(api.updateOrderStatus, "PATCH", `{"status":"cancelado"}`, cancelID, s)
	if rec.Code != 409 || !strings.Contains(rec.Body.String(), "delivery_in_progress_not_cancellable") {
		t.Fatalf("cancel in delivery: %d %s", rec.Code, rec.Body.String())
	}
	if dispatchStatus(cancelID) != "accepted" || orderStatus(cancelID) != "listo" || len(claim()) != 0 {
		t.Fatal("blocked cancellation changed the delivery")
	}
	// Delivery propio en el mismo estado conserva sus reglas: no lo bloquea este control.
	ownReady := createOrder()
	call(d.UseOwnDelivery, "POST", "", ownReady, s)
	cook(ownReady, "preparando")
	cook(ownReady, "listo")
	if rec := call(api.updateOrderStatus, "PATCH", `{"status":"cancelado"}`, ownReady, s); strings.Contains(rec.Body.String(), "delivery_in_progress_not_cancellable") {
		t.Fatalf("own delivery blocked by central rule: %d %s", rec.Code, rec.Body.String())
	}

	// Otra empresa no ve ni reintenta el despacho.
	foreign := seedInventoryScope(t, pool)
	if hidden := call(d.OrderDispatch, "GET", "", orderID, foreign); hidden.Code != 404 {
		t.Fatalf("foreign dispatch visible: %d %s", hidden.Code, hidden.Body.String())
	}
	if missing := call(d.OrganizationDelivery, "GET", "", "00000000-0000-0000-0000-000000000000", s); missing.Code != 404 {
		t.Fatalf("unknown company: %d %s", missing.Code, missing.Body.String())
	}

	// Sin Delivery Fudia activo en la empresa, un pedido nuevo no se ofrece a centrales.
	if rec := call(d.SetOrganizationDelivery, "PUT", `{"enabled":false}`, s.OrganizationID, s); rec.Code != 200 {
		t.Fatalf("disable delivery: %d %s", rec.Code, rec.Body.String())
	}
	offID := createOrder()
	var dispatches int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM delivery_dispatches WHERE order_id=$1`, offID).Scan(&dispatches); err != nil || dispatches != 0 {
		t.Fatalf("disabled company dispatched: %d %v", dispatches, err)
	}
}
