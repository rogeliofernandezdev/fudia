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
)

func TestSalonKitchenPaymentDeliveryWorkflow(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()
	nonce := time.Now().UnixNano()

	var productID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO products(organization_id,sku,name,price,active,product_type,quantity_control)
		VALUES($1,$2,$3,25,true,'prepared','none')
		RETURNING id
	`, s.OrganizationID, fmt.Sprintf("WF-%d", nonce), fmt.Sprintf("Plato flujo %d", nonce)).Scan(&productID); err != nil {
		t.Fatal(err)
	}

	var tableID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO tables(organization_id,location_id,name,seats,zone,active,qr_token,qr_enabled)
		VALUES($1,$2,$3,4,'Principal',true,md5(random()::text||clock_timestamp()::text),false)
		RETURNING id
	`, s.OrganizationID, s.LocationID, fmt.Sprintf("Mesa WF %d", nonce)).Scan(&tableID); err != nil {
		t.Fatal(err)
	}

	defer func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM orders WHERE organization_id=$1 AND table_id=$2`, s.OrganizationID, tableID)
		_, _ = pool.Exec(context.Background(), `DELETE FROM tables WHERE id=$1 AND organization_id=$2`, tableID, s.OrganizationID)
	}()

	var registerID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO cash_registers(organization_id,location_id,name,created_by)
		VALUES($1,$2,$3,$4)
		RETURNING id
	`, s.OrganizationID, s.LocationID, fmt.Sprintf("Caja WF %d", nonce), s.UserID).Scan(&registerID); err != nil {
		t.Fatal(err)
	}
	openReq := httptest.NewRequest("POST", "/v1/admin/cash-shifts", bytes.NewReader([]byte(fmt.Sprintf(`{"cashRegisterId":%q,"openingAmount":0}`, registerID))))
	openReq = openReq.WithContext(context.WithValue(openReq.Context(), scopeKey{}, s))
	openRec := httptest.NewRecorder()
	api.openCashShift(openRec, openReq)
	if openRec.Code != 201 {
		t.Fatalf("open shift: %d %s", openRec.Code, openRec.Body.String())
	}

	createBody := []byte(fmt.Sprintf(`{
		"channel":"salon",
		"tableId":%q,
		"items":[{"productId":%q,"name":"ignorado","qty":1,"unitPrice":1,"note":"sin cebolla","selections":[]}],
		"sendToKitchen":true
	}`, tableID, productID))
	createReq := httptest.NewRequest("POST", "/v1/admin/orders", bytes.NewReader(createBody))
	createReq = createReq.WithContext(context.WithValue(createReq.Context(), scopeKey{}, s))
	createRec := httptest.NewRecorder()
	api.createOrder(createRec, createReq)
	if createRec.Code != 201 {
		t.Fatalf("create order: %d %s", createRec.Code, createRec.Body.String())
	}
	var created order
	if err := json.Unmarshal(createRec.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	if created.Status != "confirmado" {
		t.Fatalf("expected confirmed order sent to kitchen, got %q", created.Status)
	}
	if created.Total != "25.00" {
		t.Fatalf("server catalog price must win, got total %q", created.Total)
	}

	// La cuenta pedida desde el chat espera la entrega del mozo, no solo Cocina.
	t.Setenv("FUDIA_CONCIERGE_API_KEY", "concierge-test-key")
	t.Setenv("FUDIA_CONCIERGE_LEGACY_AUTH", "true") // estas pruebas usan la clave estática; la firma se prueba en concierge_signature_integration_test.go
	var qrToken string
	if err := pool.QueryRow(ctx, `UPDATE tables SET qr_enabled=true WHERE id=$1 RETURNING qr_token`, tableID).Scan(&qrToken); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO organization_modules(organization_id,module_key,active) VALUES($1,'whatsapp_bot',true) ON CONFLICT(organization_id,module_key) DO UPDATE SET active=true`, s.OrganizationID); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO concierge_order_requests(organization_id,location_id,table_id,order_id,conversation_id,request_id) VALUES($1,$2,$3,$4,'bill-workflow','bill-round')`, s.OrganizationID, s.LocationID, tableID, created.ID); err != nil {
		t.Fatal(err)
	}
	checkChatBill := func(wantAvailable bool) {
		t.Helper()
		statusReq := httptest.NewRequest("GET", "/v1/integrations/concierge/"+qrToken+"/orders/"+created.ID+"?conversationId=bill-workflow", nil)
		statusReq.Header.Set("X-Fudia-Concierge-Key", "concierge-test-key")
		statusRec := httptest.NewRecorder()
		api.Routes().ServeHTTP(statusRec, statusReq)
		var state struct {
			CanRequestBill bool `json:"canRequestBill"`
		}
		if statusRec.Code != 200 || json.Unmarshal(statusRec.Body.Bytes(), &state) != nil || state.CanRequestBill != wantAvailable {
			t.Fatalf("bill availability want=%v: %d %s", wantAvailable, statusRec.Code, statusRec.Body.String())
		}
		billReq := httptest.NewRequest("POST", "/v1/integrations/concierge/"+qrToken+"/bill", strings.NewReader(`{"conversationId":"bill-workflow","requestId":"bill-workflow-1"}`))
		billReq.Header.Set("X-Fudia-Concierge-Key", "concierge-test-key")
		billRec := httptest.NewRecorder()
		api.Routes().ServeHTTP(billRec, billReq)
		if wantAvailable {
			if billRec.Code != 200 || !strings.Contains(billRec.Body.String(), `"total":"25.00"`) {
				t.Fatalf("delivered bill: %d %s", billRec.Code, billRec.Body.String())
			}
		} else if billRec.Code != 409 || !strings.Contains(billRec.Body.String(), "products_not_delivered") {
			t.Fatalf("premature bill: %d %s", billRec.Code, billRec.Body.String())
		}
	}
	checkChatBill(false)

	earlyDeliveryReq := httptest.NewRequest("PATCH", "/v1/admin/orders/"+created.ID+"/status", bytes.NewReader([]byte(`{"status":"entregado"}`)))
	earlyDeliveryReq.SetPathValue("id", created.ID)
	earlyDeliveryReq = earlyDeliveryReq.WithContext(context.WithValue(earlyDeliveryReq.Context(), scopeKey{}, s))
	earlyDeliveryRec := httptest.NewRecorder()
	api.updateOrderStatus(earlyDeliveryRec, earlyDeliveryReq)
	if earlyDeliveryRec.Code != 409 || !strings.Contains(earlyDeliveryRec.Body.String(), "invalid_transition") {
		t.Fatalf("waiter must not skip kitchen preparation: %d %s", earlyDeliveryRec.Code, earlyDeliveryRec.Body.String())
	}

	// Cobro antes de que cocina marque el pedido como listo debe estar bloqueado.
	earlyPayReq := httptest.NewRequest("POST", "/v1/admin/payments", bytes.NewReader([]byte(fmt.Sprintf(`{"orderId":%q,"method":"card","amount":5,"reference":"ANTICIPO"}`, created.ID))))
	earlyPayReq = earlyPayReq.WithContext(context.WithValue(earlyPayReq.Context(), scopeKey{}, s))
	earlyPayRec := httptest.NewRecorder()
	api.createPayment(earlyPayRec, earlyPayReq)
	if earlyPayRec.Code != 409 || !strings.Contains(earlyPayRec.Body.String(), "order_not_ready_for_payment") {
		t.Fatalf("confirmed salon order must not accept payment before ready: %d %s", earlyPayRec.Code, earlyPayRec.Body.String())
	}

	genericPrepReq := httptest.NewRequest("PATCH", "/v1/admin/orders/"+created.ID+"/status", bytes.NewReader([]byte(`{"status":"preparando"}`)))
	genericPrepReq.SetPathValue("id", created.ID)
	genericPrepReq = genericPrepReq.WithContext(context.WithValue(genericPrepReq.Context(), scopeKey{}, s))
	genericPrepRec := httptest.NewRecorder()
	api.updateOrderStatus(genericPrepRec, genericPrepReq)
	if genericPrepRec.Code != 409 || !strings.Contains(genericPrepRec.Body.String(), "kitchen_transition_required") {
		t.Fatalf("generic preparation must be blocked: %d %s", genericPrepRec.Code, genericPrepRec.Body.String())
	}

	kitchenStartReq := httptest.NewRequest("PATCH", "/v1/admin/kitchen/tickets/"+created.ID+"/status", bytes.NewReader([]byte(`{"status":"preparando"}`)))
	kitchenStartReq.SetPathValue("id", created.ID)
	kitchenStartReq = kitchenStartReq.WithContext(context.WithValue(kitchenStartReq.Context(), scopeKey{}, s))
	kitchenStartRec := httptest.NewRecorder()
	api.updateKitchenTicketStatus(kitchenStartRec, kitchenStartReq)
	if kitchenStartRec.Code != 204 {
		t.Fatalf("kitchen start: %d %s", kitchenStartRec.Code, kitchenStartRec.Body.String())
	}

	// Once preparation starts, normal cancellation is blocked regardless of payment state.
	startedCancelReq := httptest.NewRequest("PATCH", "/v1/admin/orders/"+created.ID+"/status", bytes.NewReader([]byte(`{"status":"cancelado"}`)))
	startedCancelReq.SetPathValue("id", created.ID)
	startedCancelReq = startedCancelReq.WithContext(context.WithValue(startedCancelReq.Context(), scopeKey{}, s))
	startedCancelRec := httptest.NewRecorder()
	api.updateOrderStatus(startedCancelRec, startedCancelReq)
	if startedCancelRec.Code != 409 || !strings.Contains(startedCancelRec.Body.String(), "cancellation_requires_void") {
		t.Fatalf("started preparation cancellation must be blocked: %d %s", startedCancelRec.Code, startedCancelRec.Body.String())
	}

	kitchenReadyReq := httptest.NewRequest("PATCH", "/v1/admin/kitchen/tickets/"+created.ID+"/status", bytes.NewReader([]byte(`{"status":"listo"}`)))
	kitchenReadyReq.SetPathValue("id", created.ID)
	kitchenReadyReq = kitchenReadyReq.WithContext(context.WithValue(kitchenReadyReq.Context(), scopeKey{}, s))
	kitchenReadyRec := httptest.NewRecorder()
	api.updateKitchenTicketStatus(kitchenReadyRec, kitchenReadyReq)
	if kitchenReadyRec.Code != 204 {
		t.Fatalf("kitchen ready: %d %s", kitchenReadyRec.Code, kitchenReadyRec.Body.String())
	}
	checkChatBill(false)

	// The waiter may record service before payment without releasing the table.
	unpaidDeliverReq := httptest.NewRequest("PATCH", "/v1/admin/orders/"+created.ID+"/status", bytes.NewReader([]byte(`{"status":"entregado"}`)))
	unpaidDeliverReq.SetPathValue("id", created.ID)
	unpaidDeliverReq = unpaidDeliverReq.WithContext(context.WithValue(unpaidDeliverReq.Context(), scopeKey{}, s))
	unpaidDeliverRec := httptest.NewRecorder()
	api.updateOrderStatus(unpaidDeliverRec, unpaidDeliverReq)
	if unpaidDeliverRec.Code != 200 {
		t.Fatalf("unpaid salon delivery: %d %s", unpaidDeliverRec.Code, unpaidDeliverRec.Body.String())
	}
	var delivered order
	if err := json.Unmarshal(unpaidDeliverRec.Body.Bytes(), &delivered); err != nil {
		t.Fatal(err)
	}
	if delivered.Status != "entregado" || delivered.CompletedAt != "" || delivered.PaymentStatus != "pending" {
		t.Fatalf("service must retain an open balance: %#v", delivered)
	}
	checkChatBill(true)
	checkChatBill(true)
	var billRequests int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM audit_log WHERE organization_id=$1 AND entity_id=$2 AND action='concierge.bill.requested'`, s.OrganizationID, created.ID).Scan(&billRequests); err != nil || billRequests != 1 {
		t.Fatalf("only the delivered request is recorded once: count=%d err=%v", billRequests, err)
	}
	assertOccupied := func() {
		t.Helper()
		req := httptest.NewRequest("GET", "/v1/admin/orders/floor", nil)
		req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, s))
		rec := httptest.NewRecorder()
		api.getOrdersFloor(rec, req)
		if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"status":"entregado"`) || !strings.Contains(rec.Body.String(), `"occupiedSince":`) {
			t.Fatalf("served table must remain occupied: %d %s", rec.Code, rec.Body.String())
		}
	}
	assertOccupied()
	var deliveryAudit int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM audit_log WHERE organization_id=$1 AND location_id=$2 AND user_id=$3 AND entity_id=$4 AND action='order.delivered'`, s.OrganizationID, s.LocationID, s.UserID, created.ID).Scan(&deliveryAudit); err != nil || deliveryAudit != 1 {
		t.Fatalf("waiter delivery must be audited: count=%d err=%v", deliveryAudit, err)
	}
	openListReq := httptest.NewRequest("GET", "/v1/admin/orders?status=abiertos", nil)
	openListReq = openListReq.WithContext(context.WithValue(openListReq.Context(), scopeKey{}, s))
	openListRec := httptest.NewRecorder()
	api.listOrders(openListRec, openListReq)
	if openListRec.Code != 200 || !strings.Contains(openListRec.Body.String(), created.ID) {
		t.Fatalf("served unpaid order must remain open: %d %s", openListRec.Code, openListRec.Body.String())
	}
	duplicateReq := httptest.NewRequest("POST", "/v1/admin/orders", bytes.NewReader(createBody))
	duplicateReq = duplicateReq.WithContext(context.WithValue(duplicateReq.Context(), scopeKey{}, s))
	duplicateRec := httptest.NewRecorder()
	api.createOrder(duplicateRec, duplicateReq)
	if duplicateRec.Code != 409 || !strings.Contains(duplicateRec.Body.String(), "table_occupied") {
		t.Fatalf("service must not permit another account on the table: %d %s", duplicateRec.Code, duplicateRec.Body.String())
	}
	deactivateReq := httptest.NewRequest("DELETE", "/v1/admin/tables/"+tableID, nil)
	deactivateReq.SetPathValue("id", tableID)
	deactivateReq = deactivateReq.WithContext(context.WithValue(deactivateReq.Context(), scopeKey{}, s))
	deactivateRec := httptest.NewRecorder()
	api.deactivateTable(deactivateRec, deactivateReq)
	if deactivateRec.Code != 409 || !strings.Contains(deactivateRec.Body.String(), "table_in_use") {
		t.Fatalf("served table must remain in use: %d %s", deactivateRec.Code, deactivateRec.Body.String())
	}
	releaseReq := httptest.NewRequest("PATCH", "/v1/admin/orders/"+created.ID+"/status", bytes.NewReader([]byte(`{"status":"entregado"}`)))
	releaseReq.SetPathValue("id", created.ID)
	releaseReq = releaseReq.WithContext(context.WithValue(releaseReq.Context(), scopeKey{}, s))
	releaseRec := httptest.NewRecorder()
	api.updateOrderStatus(releaseRec, releaseReq)
	if releaseRec.Code != 409 || !strings.Contains(releaseRec.Body.String(), "payment_required_before_delivery") {
		t.Fatalf("unpaid table must not be released: %d %s", releaseRec.Code, releaseRec.Body.String())
	}
	completeUnpaidReq := httptest.NewRequest("POST", "/v1/operations/pos/orders/"+created.ID+"/complete", nil)
	completeUnpaidReq.SetPathValue("id", created.ID)
	completeUnpaidReq = completeUnpaidReq.WithContext(context.WithValue(completeUnpaidReq.Context(), scopeKey{}, s))
	completeUnpaidRec := httptest.NewRecorder()
	api.completePaidOrder(completeUnpaidRec, completeUnpaidReq)
	if completeUnpaidRec.Code != 409 || !strings.Contains(completeUnpaidRec.Body.String(), "payment_incomplete") {
		t.Fatalf("POS must not close an unpaid delivered account: %d %s", completeUnpaidRec.Code, completeUnpaidRec.Body.String())
	}
	for _, foreignScope := range []scope{
		{OrganizationID: s.OrganizationID, LocationID: "00000000-0000-0000-0000-000000000001", UserID: s.UserID},
		{OrganizationID: "00000000-0000-0000-0000-000000000001", LocationID: s.LocationID, UserID: s.UserID},
	} {
		foreignReq := httptest.NewRequest("PATCH", "/v1/admin/orders/"+created.ID+"/status", bytes.NewReader([]byte(`{"status":"entregado"}`)))
		foreignReq.SetPathValue("id", created.ID)
		foreignReq = foreignReq.WithContext(context.WithValue(foreignReq.Context(), scopeKey{}, foreignScope))
		foreignRec := httptest.NewRecorder()
		api.updateOrderStatus(foreignRec, foreignReq)
		if foreignRec.Code != 404 {
			t.Fatalf("delivery/release must respect company and local: %d %s", foreignRec.Code, foreignRec.Body.String())
		}
	}
	closeBillReq := httptest.NewRequest("POST", "/v1/admin/orders/"+created.ID+"/bill/close", nil)
	closeBillReq.SetPathValue("id", created.ID)
	closeBillReq = closeBillReq.WithContext(context.WithValue(closeBillReq.Context(), scopeKey{}, s))
	closeBillRec := httptest.NewRecorder()
	api.closeOrderBill(closeBillRec, closeBillReq)
	if closeBillRec.Code != 200 {
		t.Fatalf("close bill: %d %s", closeBillRec.Code, closeBillRec.Body.String())
	}
	// Split payments and a refund remain available while the served account is unpaid.
	batchReq := httptest.NewRequest("POST", "/v1/admin/payments/batch", bytes.NewReader([]byte(fmt.Sprintf(`{"orderId":%q,"payments":[{"method":"card","amount":5,"reference":"PARCIAL"}]}`, created.ID))))
	batchReq = batchReq.WithContext(context.WithValue(batchReq.Context(), scopeKey{}, s))
	batchRec := httptest.NewRecorder()
	api.createPaymentBatch(batchRec, batchReq)
	if batchRec.Code != 201 {
		t.Fatalf("batch payment after service: %d %s", batchRec.Code, batchRec.Body.String())
	}
	var partialID string
	if err := pool.QueryRow(ctx, `SELECT id FROM payments WHERE order_id=$1 AND reference='PARCIAL'`, created.ID).Scan(&partialID); err != nil {
		t.Fatal(err)
	}
	refundReq := httptest.NewRequest("POST", "/v1/admin/payments/"+partialID+"/refund", bytes.NewReader([]byte(`{"amount":5,"reason":"Cambiar medio de pago"}`)))
	refundReq.SetPathValue("id", partialID)
	refundReq = refundReq.WithContext(context.WithValue(refundReq.Context(), scopeKey{}, s))
	refundRec := httptest.NewRecorder()
	api.refundPayment(refundRec, refundReq)
	if refundRec.Code != 204 {
		t.Fatalf("refund before closure: %d %s", refundRec.Code, refundRec.Body.String())
	}
	assertOccupied()

	payReq := httptest.NewRequest("POST", "/v1/admin/payments", bytes.NewReader([]byte(fmt.Sprintf(`{"orderId":%q,"method":"card","amount":25,"reference":"SALDO"}`, created.ID))))
	payReq = payReq.WithContext(context.WithValue(payReq.Context(), scopeKey{}, s))
	payRec := httptest.NewRecorder()
	api.createPayment(payRec, payReq)
	if payRec.Code != 201 {
		t.Fatalf("payment: %d %s", payRec.Code, payRec.Body.String())
	}
	var payment paymentView
	if err := json.Unmarshal(payRec.Body.Bytes(), &payment); err != nil {
		t.Fatal(err)
	}

	detailReq := httptest.NewRequest("GET", "/v1/admin/pos/orders/"+created.ID, nil)
	detailReq.SetPathValue("id", created.ID)
	detailReq = detailReq.WithContext(context.WithValue(detailReq.Context(), scopeKey{}, s))
	detailRec := httptest.NewRecorder()
	api.getPOSOrder(detailRec, detailReq)
	if detailRec.Code != 200 {
		t.Fatalf("paid served table detail: %d %s", detailRec.Code, detailRec.Body.String())
	}
	var detail posOrderDetail
	if err := json.Unmarshal(detailRec.Body.Bytes(), &detail); err != nil {
		t.Fatal(err)
	}
	closed := detail.Order
	if closed.CompletedAt == "" || closed.Status != "entregado" {
		t.Fatalf("closure must retain delivery and record completion: %#v", closed)
	}

	closedRefundReq := httptest.NewRequest("POST", "/v1/admin/payments/"+payment.ID+"/refund", bytes.NewReader([]byte(`{"amount":1,"reason":"Prueba posterior al cierre"}`)))
	closedRefundReq.SetPathValue("id", payment.ID)
	closedRefundReq = closedRefundReq.WithContext(context.WithValue(closedRefundReq.Context(), scopeKey{}, s))
	closedRefundRec := httptest.NewRecorder()
	api.refundPayment(closedRefundRec, closedRefundReq)
	if closedRefundRec.Code != 409 || !strings.Contains(closedRefundRec.Body.String(), "closed_order_refund_requires_void") {
		t.Fatalf("closed order refund must be blocked: %d %s", closedRefundRec.Code, closedRefundRec.Body.String())
	}

	floorReq := httptest.NewRequest("GET", "/v1/admin/orders/floor", nil)
	floorReq = floorReq.WithContext(context.WithValue(floorReq.Context(), scopeKey{}, s))
	floorRec := httptest.NewRecorder()
	api.getOrdersFloor(floorRec, floorReq)
	if floorRec.Code != 200 {
		t.Fatalf("floor: %d %s", floorRec.Code, floorRec.Body.String())
	}
	var floor struct {
		Items []struct {
			ID    string `json:"id"`
			Order *order `json:"order"`
		} `json:"items"`
	}
	if err := json.Unmarshal(floorRec.Body.Bytes(), &floor); err != nil {
		t.Fatal(err)
	}
	for _, item := range floor.Items {
		if item.ID == tableID && item.Order != nil {
			t.Fatalf("table must be free after paid delivery, got order %#v", item.Order)
		}
	}
}

func TestSalonTableOpeningIsSerializedAndChannelScoped(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()
	nonce := time.Now().UnixNano()

	var productID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO products(organization_id,sku,name,price,active,product_type,quantity_control)
		VALUES($1,$2,$3,10,true,'prepared','none')
		RETURNING id
	`, s.OrganizationID, fmt.Sprintf("TABLE-%d", nonce), fmt.Sprintf("Plato mesa %d", nonce)).Scan(&productID); err != nil {
		t.Fatal(err)
	}

	var tableID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO tables(organization_id,location_id,name,seats,zone,active,qr_token,qr_enabled)
		VALUES($1,$2,$3,4,'Principal',true,md5(random()::text||clock_timestamp()::text),false)
		RETURNING id
	`, s.OrganizationID, s.LocationID, fmt.Sprintf("Mesa Race %d", nonce)).Scan(&tableID); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM orders WHERE organization_id=$1 AND table_id=$2`, s.OrganizationID, tableID)
		_, _ = pool.Exec(context.Background(), `DELETE FROM tables WHERE id=$1 AND organization_id=$2`, tableID, s.OrganizationID)
	})

	salonNoTableReq := httptest.NewRequest("POST", "/v1/admin/orders", bytes.NewReader([]byte(fmt.Sprintf(
		`{"channel":"salon","items":[{"productId":%q,"qty":1,"unitPrice":10,"selections":[]}]}`, productID))))
	salonNoTableReq = salonNoTableReq.WithContext(context.WithValue(salonNoTableReq.Context(), scopeKey{}, s))
	salonNoTableRec := httptest.NewRecorder()
	api.createOrder(salonNoTableRec, salonNoTableReq)
	if salonNoTableRec.Code != 400 || !strings.Contains(salonNoTableRec.Body.String(), "table_required") {
		t.Fatalf("salon without table must be rejected: %d %s", salonNoTableRec.Code, salonNoTableRec.Body.String())
	}

	counterBody := []byte(fmt.Sprintf(
		`{"channel":"mostrador","tableId":%q,"items":[{"productId":%q,"qty":1,"unitPrice":10,"selections":[]}]}`,
		tableID, productID))
	counterReq := httptest.NewRequest("POST", "/v1/admin/orders", bytes.NewReader(counterBody))
	counterReq = counterReq.WithContext(context.WithValue(counterReq.Context(), scopeKey{}, s))
	counterRec := httptest.NewRecorder()
	api.createOrder(counterRec, counterReq)
	if counterRec.Code != 400 || !strings.Contains(counterRec.Body.String(), "table_not_allowed") {
		t.Fatalf("non-salon table ownership must be rejected: %d %s", counterRec.Code, counterRec.Body.String())
	}

	body := []byte(fmt.Sprintf(
		`{"channel":"salon","tableId":%q,"items":[{"productId":%q,"qty":1,"unitPrice":10,"selections":[]}]}`,
		tableID, productID))
	codes := make(chan int, 2)
	bodies := make(chan string, 2)
	var wg sync.WaitGroup
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			req := httptest.NewRequest("POST", "/v1/admin/orders", bytes.NewReader(body))
			req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, s))
			rec := httptest.NewRecorder()
			api.createOrder(rec, req)
			codes <- rec.Code
			bodies <- rec.Body.String()
		}()
	}
	wg.Wait()
	close(codes)
	close(bodies)

	successes, conflicts := 0, 0
	for code := range codes {
		if code == 201 {
			successes++
		}
		if code == 409 {
			conflicts++
		}
	}
	allBodies := ""
	for body := range bodies {
		allBodies += body
	}
	if successes != 1 || conflicts != 1 || !strings.Contains(allBodies, "table_occupied") {
		t.Fatalf("expected one opened table and one table_occupied conflict, success=%d conflict=%d bodies=%s", successes, conflicts, allBodies)
	}

	var openOrders int
	if err := pool.QueryRow(ctx, `
		SELECT count(*)
		FROM orders
		WHERE organization_id=$1 AND table_id=$2 AND status NOT IN ('entregado','cancelado')
	`, s.OrganizationID, tableID).Scan(&openOrders); err != nil {
		t.Fatal(err)
	}
	if openOrders != 1 {
		t.Fatalf("expected exactly one open order for table, got %d", openOrders)
	}

	deactivateReq := httptest.NewRequest("DELETE", "/v1/admin/tables/"+tableID, nil)
	deactivateReq.SetPathValue("id", tableID)
	deactivateReq = deactivateReq.WithContext(context.WithValue(deactivateReq.Context(), scopeKey{}, s))
	deactivateRec := httptest.NewRecorder()
	api.deactivateTable(deactivateRec, deactivateReq)
	if deactivateRec.Code != 409 || !strings.Contains(deactivateRec.Body.String(), "table_in_use") {
		t.Fatalf("occupied table deactivation must be blocked: %d %s", deactivateRec.Code, deactivateRec.Body.String())
	}
}

func TestTablesAndZonesAreIsolatedByLocation(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()
	nonce := time.Now().UnixNano()

	var secondLocationID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO locations(organization_id,name,code,address)
		VALUES($1,$2,$3,'')
		RETURNING id
	`, s.OrganizationID, fmt.Sprintf("Sucursal %d", nonce), fmt.Sprintf("S%d", nonce%1000000)).Scan(&secondLocationID); err != nil {
		t.Fatal(err)
	}
	s2 := s
	s2.LocationID = secondLocationID

	zoneName := fmt.Sprintf("Terraza %d", nonce)
	createZoneFor := func(current scope) zone {
		req := httptest.NewRequest("POST", "/v1/admin/zones", bytes.NewReader([]byte(fmt.Sprintf(`{"name":%q,"sortOrder":1}`, zoneName))))
		req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, current))
		rec := httptest.NewRecorder()
		api.createZone(rec, req)
		if rec.Code != 201 {
			t.Fatalf("create zone at %s: %d %s", current.LocationID, rec.Code, rec.Body.String())
		}
		var value zone
		if err := json.Unmarshal(rec.Body.Bytes(), &value); err != nil {
			t.Fatal(err)
		}
		return value
	}
	firstZone := createZoneFor(s)
	secondZone := createZoneFor(s2)

	tableName := fmt.Sprintf("Mesa compartida %d", nonce)
	tableBody := []byte(fmt.Sprintf(`{"name":%q,"seats":4,"zone":%q}`, tableName, zoneName))
	createTableFor := func(current scope) table {
		req := httptest.NewRequest("POST", "/v1/admin/tables", bytes.NewReader(tableBody))
		req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, current))
		rec := httptest.NewRecorder()
		api.createTable(rec, req)
		if rec.Code != 201 {
			t.Fatalf("create table at %s: %d %s", current.LocationID, rec.Code, rec.Body.String())
		}
		var value table
		if err := json.Unmarshal(rec.Body.Bytes(), &value); err != nil {
			t.Fatal(err)
		}
		return value
	}
	firstTable := createTableFor(s)
	secondTable := createTableFor(s2)
	if firstTable.ID == secondTable.ID {
		t.Fatal("locations must have different physical table rows")
	}

	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM tables WHERE id=$1 OR id=$2`, firstTable.ID, secondTable.ID)
		_, _ = pool.Exec(context.Background(), `DELETE FROM zones WHERE id=$1 OR id=$2`, firstZone.ID, secondZone.ID)
		_, _ = pool.Exec(context.Background(), `DELETE FROM locations WHERE id=$1 AND organization_id=$2`, secondLocationID, s.OrganizationID)
	})

	invalidZoneReq := httptest.NewRequest("POST", "/v1/admin/tables", bytes.NewReader([]byte(fmt.Sprintf(`{"name":%q,"seats":2,"zone":"No existe"}`, "Mesa inválida"))))
	invalidZoneReq = invalidZoneReq.WithContext(context.WithValue(invalidZoneReq.Context(), scopeKey{}, s))
	invalidZoneRec := httptest.NewRecorder()
	api.createTable(invalidZoneRec, invalidZoneReq)
	if invalidZoneRec.Code != 400 || !strings.Contains(invalidZoneRec.Body.String(), "invalid_zone") {
		t.Fatalf("unknown table zone must be rejected: %d %s", invalidZoneRec.Code, invalidZoneRec.Body.String())
	}

	assertTableList := func(current scope, wantID string) {
		req := httptest.NewRequest("GET", "/v1/admin/tables?page=1&pageSize=20", nil)
		req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, current))
		rec := httptest.NewRecorder()
		api.listTables(rec, req)
		if rec.Code != 200 {
			t.Fatalf("list tables: %d %s", rec.Code, rec.Body.String())
		}
		var body struct {
			Items []table `json:"items"`
			Total int     `json:"total"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		found := false
		for _, item := range body.Items {
			if item.ID == wantID {
				found = true
			}
		}
		if !found {
			t.Fatalf("location %s did not return its table %s: %#v", current.LocationID, wantID, body.Items)
		}
		for _, item := range body.Items {
			if item.Name == tableName && item.ID != wantID {
				t.Fatalf("location %s leaked table %s from another site", current.LocationID, item.ID)
			}
		}
	}
	assertTableList(s, firstTable.ID)
	assertTableList(s2, secondTable.ID)

	deactivateZoneReq := httptest.NewRequest("DELETE", "/v1/admin/zones/"+firstZone.ID, nil)
	deactivateZoneReq.SetPathValue("id", firstZone.ID)
	deactivateZoneReq = deactivateZoneReq.WithContext(context.WithValue(deactivateZoneReq.Context(), scopeKey{}, s))
	deactivateZoneRec := httptest.NewRecorder()
	api.deactivateZone(deactivateZoneRec, deactivateZoneReq)
	if deactivateZoneRec.Code != 409 || !strings.Contains(deactivateZoneRec.Body.String(), "zone_in_use") {
		t.Fatalf("zone with active tables must be blocked: %d %s", deactivateZoneRec.Code, deactivateZoneRec.Body.String())
	}

	renamedZone := zoneName + " Norte"
	renameReq := httptest.NewRequest("PATCH", "/v1/admin/zones/"+firstZone.ID, bytes.NewReader([]byte(fmt.Sprintf(`{"name":%q,"sortOrder":1,"active":true}`, renamedZone))))
	renameReq.SetPathValue("id", firstZone.ID)
	renameReq = renameReq.WithContext(context.WithValue(renameReq.Context(), scopeKey{}, s))
	renameRec := httptest.NewRecorder()
	api.updateZone(renameRec, renameReq)
	if renameRec.Code != 200 {
		t.Fatalf("rename zone: %d %s", renameRec.Code, renameRec.Body.String())
	}

	var firstTableZone, secondTableZone string
	if err := pool.QueryRow(ctx, `SELECT zone FROM tables WHERE id=$1`, firstTable.ID).Scan(&firstTableZone); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `SELECT zone FROM tables WHERE id=$1`, secondTable.ID).Scan(&secondTableZone); err != nil {
		t.Fatal(err)
	}
	if firstTableZone != renamedZone {
		t.Fatalf("renamed zone was not propagated to local table: %q", firstTableZone)
	}
	if secondTableZone != zoneName {
		t.Fatalf("zone rename leaked to another location: %q", secondTableZone)
	}

	qrReq := httptest.NewRequest("GET", "/v1/public/tables/"+secondTable.QrToken, nil)
	qrReq.SetPathValue("token", secondTable.QrToken)
	qrRec := httptest.NewRecorder()
	api.getTableByQR(qrRec, qrReq)
	if qrRec.Code != 200 {
		t.Fatalf("public QR: %d %s", qrRec.Code, qrRec.Body.String())
	}
	var qr struct {
		LocName string `json:"locationName"`
	}
	if err := json.Unmarshal(qrRec.Body.Bytes(), &qr); err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(qr.LocName, "Sucursal ") {
		t.Fatalf("QR resolved wrong location: %#v", qr)
	}

	foreignTableBody := []byte(fmt.Sprintf(
		`{"channel":"salon","tableId":%q,"items":[{"productId":"00000000-0000-0000-0000-000000000001","qty":1,"unitPrice":1,"selections":[]}]}`,
		firstTable.ID))
	foreignReq := httptest.NewRequest("POST", "/v1/admin/orders", bytes.NewReader(foreignTableBody))
	foreignReq = foreignReq.WithContext(context.WithValue(foreignReq.Context(), scopeKey{}, s2))
	foreignRec := httptest.NewRecorder()
	api.createOrder(foreignRec, foreignReq)
	if foreignRec.Code != 400 || !strings.Contains(foreignRec.Body.String(), "invalid_order") {
		t.Fatalf("cross-location table use must be rejected: %d %s", foreignRec.Code, foreignRec.Body.String())
	}
}
