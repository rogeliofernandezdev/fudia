package httpapi

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/infrastructure/postgres"
)

func TestDeliveryCatalogPairingRetainsCredentialsAtomically(t *testing.T) {
	db := integrationPool(t)
	api := New(db)
	tenant := seedIsolationTenant(t, api)
	resources := seedVictimResources(t, api, tenant, tenant.s.LocationID)
	repo := postgres.New(db)
	ctx := context.Background()
	existing, err := repo.Connection(ctx, tenant.s, resources["deliveryconnection"])
	if err != nil {
		t.Fatal(err)
	}
	one := 1
	link, err := repo.SaveConnection(ctx, tenant.s, existing, func(id string) (domain.ConnectionCredential, error) {
		if id != existing.ID {
			t.Fatal("pairing did not reuse the same connection")
		}
		return domain.ConnectionCredential{
			BasePath: "https://delivery.example/pos/v2", KeyVersion: &one,
			Nonce: bytes.Repeat([]byte{1}, 12), Sealed: bytes.Repeat([]byte{2}, 32),
		}, nil
	})
	if err != nil || !link.OutboundConfigured || link.BasePath != "https://delivery.example/pos/v2" {
		t.Fatalf("invalid connection response: %+v %v", link, err)
	}
	credential, err := repo.ConnectionCredential(ctx, link.ID, link.Provider)
	if err != nil || credential.BasePath != link.BasePath || credential.Revision != 1 {
		t.Fatalf("invalid persisted connection credentials: %v", err)
	}
	link.BusinessName = "Cambio que debe revertirse"
	_, err = repo.SaveConnection(ctx, tenant.s, link, func(string) (domain.ConnectionCredential, error) {
		return domain.ConnectionCredential{}, errors.New("credential preparation failed")
	})
	if err == nil {
		t.Fatal("pairing committed a failed credential update")
	}
	restored, err := repo.Connection(ctx, tenant.s, link.ID)
	if err != nil || restored.BusinessName != existing.BusinessName || restored.BasePath != credential.BasePath {
		t.Fatal("pairing failed to roll back the connection and credentials together")
	}
}

func TestDeliveryCatalogExternalOrderAndStockOutbox(t *testing.T) {
	db := integrationPool(t)
	api := New(db)
	tenant := seedIsolationTenant(t, api)
	org, loc := tenant.s.OrganizationID, tenant.s.LocationID
	resources := seedVictimResources(t, api, tenant, loc)
	link, product := resources["deliveryconnection"], resources["product"]
	ctx := context.Background()
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := db.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	token := strings.Repeat("delta-order-token-", 3)
	hash := sha256.Sum256([]byte(token))
	remote := randomUUID()
	provider := "test-" + strings.ReplaceAll(randomUUID(), "-", "")[:20]
	exec(`INSERT INTO delivery_catalog_providers(code,name,api_origin,enabled,price_step_cents,key_version,nonce,encrypted_credentials)
	VALUES($1,'Proveedor demo','https://provider.example',true,10,1,''::bytea,''::bytea)`, provider)
	t.Cleanup(func() {
		_, _ = db.Exec(ctx, "DELETE FROM delivery_catalog_providers WHERE code=$1", provider)
	})
	exec(`UPDATE delivery_catalog_connections SET provider=$2,external_connection_id=$3,order_token_digest=$4,
	stock_sync_enabled=true,verified_provider_revision=1,
	verification='{"level":"declared","contract":{"version":"1.0.0","operations":["inventory.availability","orders.status","catalog.price"]}}'
	WHERE id=$1`, link, provider, remote, hash[:])
	exec("UPDATE products SET quantity_control='portions',price=20 WHERE id=$1", product)
	exec(`INSERT INTO product_availability(organization_id,location_id,product_id,business_date,portion_quantity)
	VALUES($1,$2,$3,(now() AT TIME ZONE 'America/Lima')::date,5)`, org, loc, product)
	var publication string
	err := db.QueryRow(ctx, `INSERT INTO delivery_catalog_publications(connection_id,organization_id,location_id,product_id,name,app_price,is_available)
	VALUES($1,$2,$3,$4,'Lomo',23,true) RETURNING id`, link, org, loc, product).Scan(&publication)
	if err != nil {
		t.Fatal(err)
	}
	exec("UPDATE delivery_catalog_publications SET status='published' WHERE id=$1", publication)
	current := func() int64 {
		t.Helper()
		var v int64
		err := db.QueryRow(ctx, "SELECT desired_revision FROM delivery_catalog_stock_state WHERE publication_id=$1", publication).Scan(&v)
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	before := current()
	// Work resulting from an uncommitted sale must disappear along with the sale.
	tx, err := db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, "UPDATE product_availability SET sold_quantity=1 WHERE product_id=$1 AND location_id=$2", product, loc); err != nil {
		_ = tx.Rollback(ctx)
		t.Fatal(err)
	}
	if err = tx.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	if current() != before {
		t.Fatal("rolled-back sale changed the stock revision")
	}
	total, delivery, collection, commission, commissionTax, net := int64(2800), int64(500), int64(2300), int64(230), int64(41), int64(2029)
	body := domain.ExternalOrderInput{
		ConnectionID: remote, ExternalID: "DEMO-123", CustomerName: "Prueba delivery", CreatedAt: time.Now().UTC(),
		Lines: []domain.ExternalOrderLine{{ProductID: product, Quantity: 1, UnitMinor: &collection}},
		Amounts: domain.ExternalAmounts{Currency: "PEN", TotalMinor: &total, DeliveryMinor: &delivery, RestaurantCollectMinor: &collection,
			CommissionMinor: &commission, CommissionTaxMinor: &commissionTax, RestaurantReceivableMinor: &net},
	}
	post := func(token string, body any) *httptest.ResponseRecorder {
		t.Helper()
		raw, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest("POST", "/v1/integrations/delivery-catalog/"+provider+"/orders", bytes.NewReader(raw))
		req.Header.Set("Authorization", "Bearer "+token)
		out := httptest.NewRecorder()
		api.Routes().ServeHTTP(out, req)
		return out
	}
	if out := post(strings.Repeat("unowned-credential-", 3), body); out.Code != 401 {
		t.Fatalf("wrong credential: %d", out.Code)
	}
	received := post(token, body)
	if received.Code != 201 {
		t.Fatalf("receive: %d %s", received.Code, received.Body)
	}
	var staged domain.ExternalOrder
	if err = json.Unmarshal(received.Body.Bytes(), &staged); err != nil || staged.Status != "received" || staged.OrderID != "" {
		t.Fatalf("expected unapproved receipt: %v, %s", err, received.Body)
	}
	if out := post(token, body); out.Code != 200 {
		t.Fatalf("duplicate: %d %s", out.Code, out.Body)
	}
	different := body
	different.Notes = "different payload"
	if out := post(token, different); out.Code != 409 {
		t.Fatalf("mismatched replay: %d %s", out.Code, out.Body)
	}
	if current() != before {
		t.Fatal("receiving an external order affected stock before approval")
	}
	user := companySession(t, api, tenant.s)
	// El pedido recibido aparece en la campana y directo en Pedidos -> Delivery, sin deliveryFee ni comisiones.
	noticesRes := user("GET", "/v1/admin/notices", nil)
	if noticesRes.Code != 200 || !strings.Contains(noticesRes.Body.String(), staged.ID) || !strings.Contains(noticesRes.Body.String(), `"delivery_order"`) {
		t.Fatalf("expected external delivery notice in bell: %d %s", noticesRes.Code, noticesRes.Body)
	}
	ordersList := user("GET", "/v1/admin/orders?channel=delivery", nil)
	if ordersList.Code != 200 || !strings.Contains(ordersList.Body.String(), staged.ID) || !strings.Contains(ordersList.Body.String(), `"externalPending":true`) || !strings.Contains(ordersList.Body.String(), `"total":"23.00"`) || !strings.Contains(ordersList.Body.String(), `"deliveryFee":"0.00"`) || strings.Contains(ordersList.Body.String(), `"collectedByNames":null`) {
		t.Fatalf("expected pending external order in delivery orders list: %d %s", ordersList.Code, ordersList.Body)
	}
	stagedDetail := user("GET", "/v1/admin/orders/"+staged.ID, nil)
	if stagedDetail.Code != 200 || !strings.Contains(stagedDetail.Body.String(), `"externalPending":true`) || !strings.Contains(stagedDetail.Body.String(), `"unitPrice":"23.00"`) || !strings.Contains(stagedDetail.Body.String(), `"deliveryFee":"0.00"`) || !strings.Contains(stagedDetail.Body.String(), `"collectedByNames":[]`) {
		t.Fatalf("expected pending external order detail: %d %s", stagedDetail.Code, stagedDetail.Body)
	}
	path := "/v1/admin/external-delivery-orders/" + staged.ID + "/decision"
	approve := user("POST", path, map[string]string{"decision": "accept"})
	if approve.Code != 200 {
		t.Fatalf("accept: %d %s", approve.Code, approve.Body)
	}
	var accepted domain.ExternalOrder
	if err = json.Unmarshal(approve.Body.Bytes(), &accepted); err != nil || accepted.Status != "accepted" || accepted.OrderID == "" {
		t.Fatalf("expected approved order: %v, %s", err, approve.Body)
	}
	var localTotal, localUnit, deliveryFee, channel string
	err = db.QueryRow(ctx, `SELECT o.total::text,i.unit_price::text,o.delivery_fee::text,o.channel
	FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.id=$1`, accepted.OrderID).Scan(&localTotal, &localUnit, &deliveryFee, &channel)
	if err != nil || localTotal != "23.00" || localUnit != "23.00" || deliveryFee != "0.00" || channel != "delivery" {
		t.Fatalf("local price, fee or channel: %s %s %s %s %v", localTotal, localUnit, deliveryFee, channel, err)
	}
	noticesAfter := user("GET", "/v1/admin/notices", nil)
	if noticesAfter.Code != 200 || strings.Contains(noticesAfter.Body.String(), staged.ID) {
		t.Fatalf("accepted external order notice should clear from pending bell: %d %s", noticesAfter.Code, noticesAfter.Body)
	}
	acceptedDetail := user("GET", "/v1/admin/orders/"+staged.ID, nil)
	if acceptedDetail.Code != 200 || !strings.Contains(acceptedDetail.Body.String(), accepted.OrderID) || strings.Contains(acceptedDetail.Body.String(), `"externalPending":true`) {
		t.Fatalf("expected staged id detail to resolve to accepted order: %d %s", acceptedDetail.Code, acceptedDetail.Body)
	}
	if accepted.Input.Amounts.CommissionTaxMinor == nil || *accepted.Input.Amounts.RestaurantReceivableMinor != 2029 {
		t.Fatal("the accepted order lost the marketplace breakdown")
	}
	if current() <= before {
		var sold int
		var control string
		err := db.QueryRow(ctx, `SELECT a.sold_quantity,p.quantity_control FROM product_availability a JOIN products p ON p.id=a.product_id WHERE a.product_id=$1 AND a.location_id=$2`, product, loc).Scan(&sold, &control)
		t.Fatalf("approval did not enqueue a newer stock revision: before=%d after=%d sold=%d control=%s query=%v", before, current(), sold, control, err)
	}
	if _, err := postgres.New(db).StockWork(ctx, publication, before); err != domain.ErrNotFound {
		t.Fatalf("old stock task should become obsolete: %v", err)
	}
	if out := user("POST", path, map[string]string{"decision": "accept"}); out.Code != 200 || !strings.Contains(out.Body.String(), accepted.OrderID) {
		t.Fatalf("duplicate approval: %d %s", out.Code, out.Body)
	}
	if len(accepted.ProductLocalPrices) != 1 || accepted.ProductLocalPrices[0] == nil || *accepted.ProductLocalPrices[0] != 2000 {
		t.Fatalf("incorrect local price snapshot: %v", accepted.ProductLocalPrices)
	}
	exec("UPDATE products SET price=21 WHERE id=$1", product)
	repo := postgres.New(db)
	var autoRevision *int64
	if err := db.QueryRow(ctx, "SELECT price_revision FROM delivery_catalog_publications WHERE id=$1", publication).Scan(&autoRevision); err != nil {
		t.Fatalf("query price revision: %v", err)
	}
	if autoRevision != nil {
		t.Fatalf("product price update must not overwrite independent delivery price: revision=%d", *autoRevision)
	}
	var revision int64
	if err := db.QueryRow(ctx, "SELECT desired_revision FROM delivery_order_status_state WHERE receipt_id=$1", accepted.ID).Scan(&revision); err != nil {
		t.Fatal(err)
	}
	progress, err := repo.OrderProgress(ctx, accepted.ID, revision)
	if err != nil || progress.Snapshot.Status != "accepted" || progress.Snapshot.InventoryVersions[product] == "" {
		t.Fatalf("missing progress: %+v %v", progress, err)
	}
	settlementPath := "/v1/admin/delivery-integrations/" + link + "/settlements"
	ledger := user("GET", settlementPath, nil)
	var page domain.SettlementPage
	if ledger.Code != 200 || json.Unmarshal(ledger.Body.Bytes(), &page) != nil || len(page.Items) != 1 ||
		page.Items[0].EstimatedMinor == nil || *page.Items[0].EstimatedMinor != 271 || *page.Items[0].ProductLocalPrices[0] != 2000 {
		t.Fatalf("settlement: %d %s", ledger.Code, ledger.Body)
	}
	confirmed := int64(271)
	settlement := domain.SettlementConfirmation{Currency: "PEN", ConfirmedMinor: &confirmed, Reference: "Demo liquidación"}
	for i := 0; i < 2; i++ {
		if out := user("POST", settlementPath+"/"+accepted.ID, settlement); out.Code != 200 {
			t.Fatalf("confirm %d: %d %s", i, out.Code, out.Body)
		}
	}
	incorrect := int64(272)
	settlement.ConfirmedMinor = &incorrect
	if out := user("POST", settlementPath+"/"+accepted.ID, settlement); out.Code != 409 {
		t.Fatalf("different settlement: %d %s", out.Code, out.Body)
	}
	if err := repo.QueuePrice(ctx, tenant.s, link, publication, "24.00", 1); err != nil {
		t.Fatal(err)
	}
	var priceRevision int64
	if err := db.QueryRow(ctx, "SELECT price_revision FROM delivery_catalog_publications WHERE id=$1", publication).Scan(&priceRevision); err != nil {
		t.Fatal(err)
	}
	if work, err := repo.PriceWork(ctx, publication, priceRevision); err != nil || work.Snapshot.AppPrice != "24.00" {
		t.Fatalf("price work: %+v %v", work, err)
	}
	if err := repo.RecordPriceAttempt(ctx, publication, priceRevision, "applied", ""); err != nil {
		t.Fatal(err)
	}
	var price string
	if err := db.QueryRow(ctx, "SELECT app_price::text FROM delivery_catalog_publications WHERE id=$1", publication).Scan(&price); err != nil || price != "24.00" {
		t.Fatalf("confirmed price: %s %v", price, err)
	}
	body.ExternalID = "DEMO-456"
	if out := post(token, body); out.Code != 201 {
		t.Fatalf("second receipt: %d %s", out.Code, out.Body)
	}
	peer := func(action string, value any) *httptest.ResponseRecorder {
		raw, _ := json.Marshal(value)
		req := httptest.NewRequest("POST", "/v1/integrations/delivery-catalog/"+provider+"/orders/"+body.ExternalID+"/"+action, bytes.NewReader(raw))
		req.Header.Set("Authorization", "Bearer "+token)
		out := httptest.NewRecorder()
		api.Routes().ServeHTTP(out, req)
		return out
	}
	request := map[string]string{"connectionId": remote}
	peerAccepted := peer("accept", request)
	if peerAccepted.Code != 200 {
		t.Fatalf("provider approval: %d %s", peerAccepted.Code, peerAccepted.Body)
	}
	var peerReceipt domain.ExternalOrder
	if err := json.Unmarshal(peerAccepted.Body.Bytes(), &peerReceipt); err != nil || peerReceipt.Status != "accepted" {
		t.Fatalf("provider receipt: %v %s", err, peerAccepted.Body)
	}
	if out := peer("accept", request); out.Code != 200 || !strings.Contains(out.Body.String(), peerReceipt.OrderID) {
		t.Fatalf("duplicate provider approval: %d %s", out.Code, out.Body)
	}
	request["reason"] = "Pedido cancelado en prueba"
	for i := 0; i < 2; i++ {
		if out := peer("cancel", request); out.Code != 204 {
			t.Fatalf("cancel approved %d: %d %s", i, out.Code, out.Body)
		}
	}
	var cancelled string
	if err := db.QueryRow(ctx, "SELECT status FROM orders WHERE id=$1", peerReceipt.OrderID).Scan(&cancelled); err != nil || cancelled != "cancelado" {
		t.Fatalf("native cancellation: %s %v", cancelled, err)
	}
	// Entregado en Fudia es entregado al repartidor: la plataforma sigue el recorrido.
	exec("UPDATE orders SET status='entregado',completed_at=now() WHERE id=$1", accepted.OrderID)
	if err := db.QueryRow(ctx, "SELECT desired_revision FROM delivery_order_status_state WHERE receipt_id=$1", accepted.ID).Scan(&revision); err != nil {
		t.Fatal(err)
	}
	if handed, err := repo.OrderProgress(ctx, accepted.ID, revision); err != nil || handed.Snapshot.Status != "dispatched" {
		t.Fatalf("handover to courier: %+v %v", handed, err)
	}

	// Pagado en la app: la plataforma informa que el local no cobra nada.
	none := int64(0)
	body.ExternalID = "DEMO-789"
	body.Amounts.RestaurantCollectMinor = &none
	if out := post(token, body); out.Code != 201 {
		t.Fatalf("prepaid receipt: %d %s", out.Code, out.Body)
	}
	if list := user("GET", "/v1/admin/orders?channel=delivery", nil); !strings.Contains(list.Body.String(), `"externalPrepaid":true`) || !strings.Contains(list.Body.String(), `"total":"23.00"`) {
		t.Fatalf("a prepaid order keeps the price of its dishes: %s", list.Body)
	}
	delete(request, "reason")
	prepaidOut := peer("accept", request)
	var prepaid domain.ExternalOrder
	if err := json.Unmarshal(prepaidOut.Body.Bytes(), &prepaid); err != nil || prepaid.Status != "accepted" {
		t.Fatalf("prepaid approval: %d %s", prepaidOut.Code, prepaidOut.Body)
	}
	if detail := user("GET", "/v1/admin/orders/"+prepaid.OrderID, nil); !strings.Contains(detail.Body.String(), `"externalPrepaid":true`) || !strings.Contains(detail.Body.String(), `"remainingAmount":"23.00"`) {
		t.Fatalf("prepaid detail: %s", detail.Body)
	}
	owed := user("GET", settlementPath, nil)
	if !strings.Contains(owed.Body.String(), `"platformOwes":true`) {
		t.Fatalf("the platform owes a prepaid order: %s", owed.Body)
	}
}
