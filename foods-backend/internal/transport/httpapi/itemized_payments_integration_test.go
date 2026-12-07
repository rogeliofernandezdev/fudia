package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"github.com/foods-platform/foods-backend/internal/platform/idempotency"
	"github.com/jackc/pgx/v5/pgxpool"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

type itemPaymentFixture struct {
	t    *testing.T
	pool *pgxpool.Pool
	api  *integrationAPI
	s    scope
}

func newItemPaymentFixture(t *testing.T, fiscal bool) *itemPaymentFixture {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()
	grantCashManagementForPaymentTest(t, api, s)
	f := &itemPaymentFixture{t, pool, api, s}
	var register, profile string
	if err := pool.QueryRow(ctx, `INSERT INTO cash_registers(organization_id,location_id,name,created_by) VALUES($1,$2,'Caja por persona',$3) RETURNING id`, s.OrganizationID, s.LocationID, s.UserID).Scan(&register); err != nil {
		t.Fatal(err)
	}
	f.expect(f.call(api.openCashShift, "POST", fmt.Sprintf(`{"cashRegisterId":%q,"openingAmount":100}`, register), nil, ""), 201)
	if fiscal {
		if _, err := pool.Exec(ctx, `INSERT INTO organization_modules(organization_id,module_key,active) VALUES($1,'facturacion',true) ON CONFLICT(organization_id,module_key) DO UPDATE SET active=true`, s.OrganizationID); err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, `UPDATE organizations SET tax_id=$2 WHERE id=$1`, s.OrganizationID, testRUC()); err != nil {
			t.Fatal(err)
		}
		if err := pool.QueryRow(ctx, `SELECT fiscal_profile_id FROM locations WHERE id=$1`, s.LocationID).Scan(&profile); err != nil {
			t.Fatal(err)
		}
		e := api.handlers.EInvoicing
		f.expect(f.call(e.SaveProfile, "PUT", `{"provider":"fake","environment":"test"}`, map[string]string{"id": profile}, ""), 200)
		f.expect(f.call(e.SaveLocation, "PUT", `{"defaultDocument":"none","series":{"receipt":"B001","invoice":"F001"}}`, map[string]string{"id": s.LocationID}, ""), 200)
	}
	return f
}
func (f *itemPaymentFixture) call(handler http.HandlerFunc, method, body string, path map[string]string, key string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, "/test", strings.NewReader(body))
	r = r.WithContext(context.WithValue(r.Context(), scopeKey{}, f.s))
	for k, v := range path {
		r.SetPathValue(k, v)
	}
	if key != "" {
		r.Header.Set("Idempotency-Key", key)
		r = r.WithContext(idempotency.WithKey(r.Context(), key))
	}
	w := httptest.NewRecorder()
	handler(w, r)
	return w
}
func (f *itemPaymentFixture) expect(w *httptest.ResponseRecorder, status int) {
	f.t.Helper()
	if w.Code != status {
		f.t.Fatalf("want %d got %d: %s", status, w.Code, w.Body.String())
	}
}
func (f *itemPaymentFixture) order() (string, []string) {
	f.t.Helper()
	ctx := context.Background()
	var orderID, tableID string
	if err := f.pool.QueryRow(ctx, `INSERT INTO tables(organization_id,location_id,name,seats,zone,qr_token) VALUES($1,$2,$3,4,'Principal',gen_random_uuid()::text) RETURNING id`, f.s.OrganizationID, f.s.LocationID, fmt.Sprintf("Mesa compartida %d", time.Now().UnixNano())).Scan(&tableID); err != nil {
		f.t.Fatal(err)
	}
	if err := f.pool.QueryRow(ctx, `INSERT INTO orders(organization_id,location_id,code,channel,status,subtotal,total,table_id,created_by,waiter_id,bill_closed_at) VALUES($1,$2,$3,'salon','entregado',51,51,$4,$5,$5,now()) RETURNING id`, f.s.OrganizationID, f.s.LocationID, fmt.Sprintf("PED-SPLIT-%d", time.Now().UnixNano()), tableID, f.s.UserID).Scan(&orderID); err != nil {
		f.t.Fatal(err)
	}
	ids := []string{}
	for _, item := range [][2]string{{"Arroz con pollo", "20"}, {"Chicha morada", "5"}, {"Arroz chaufa", "22"}, {"Inka Cola", "4"}} {
		var id, productID string
		if err := f.pool.QueryRow(ctx, `INSERT INTO products(organization_id,sku,name,price) VALUES($1,$2,$3,$4::numeric) RETURNING id`, f.s.OrganizationID, fmt.Sprintf("SPLIT-%d", time.Now().UnixNano()), item[0], item[1]).Scan(&productID); err != nil {
			f.t.Fatal(err)
		}
		if err := f.pool.QueryRow(ctx, `INSERT INTO order_items(organization_id,order_id,product_id,name,qty,unit_price) VALUES($1,$2,$3,$4,1,$5::numeric) RETURNING id`, f.s.OrganizationID, orderID, productID, item[0], item[1]).Scan(&id); err != nil {
			f.t.Fatal(err)
		}
		ids = append(ids, id)
	}
	return orderID, ids
}
func TestItemizedPaymentsKeepIndividualProductsAndFiscalDocuments(t *testing.T) {
	f := newItemPaymentFixture(t, true)
	order, items := f.order()
	ctx := context.Background()
	body := fmt.Sprintf(`{"orderId":%q,"method":"card","amount":25,"items":[{"orderItemId":%q,"qty":"1"},{"orderItemId":%q,"qty":"1"}],"fiscal":{"documentType":"receipt"}}`, order, items[0], items[1])
	first := f.call(f.api.createPayment, "POST", body, nil, "items-first")
	f.expect(first, 201)
	var charge struct {
		ID             string                      `json:"id"`
		Items          []json.RawMessage           `json:"items"`
		FiscalDocument struct{ ID, Number string } `json:"fiscalDocument"`
	}
	if err := json.Unmarshal(first.Body.Bytes(), &charge); err != nil || len(charge.Items) != 2 || charge.FiscalDocument.ID == "" {
		t.Fatalf("individual charge: %s %v", first.Body.String(), err)
	}
	replay := f.call(f.api.createPayment, "POST", body, nil, "items-first")
	f.expect(replay, 201)
	if !bytes.Equal(first.Body.Bytes(), replay.Body.Bytes()) {
		t.Fatal("replay changed the confirmed charge")
	}
	var complete bool
	if err := f.pool.QueryRow(ctx, `SELECT completed_at IS NOT NULL FROM orders WHERE id=$1`, order).Scan(&complete); err != nil || complete {
		t.Fatalf("first person's payment closed the table: %v", err)
	}
	f.expect(f.call(f.api.createPayment, "POST", body, nil, "items-duplicate"), 409)
	wrong := fmt.Sprintf(`{"orderId":%q,"method":"card","amount":21,"items":[{"orderItemId":%q,"qty":"1"}]}`, order, items[2])
	f.expect(f.call(f.api.createPayment, "POST", wrong, nil, ""), 409)
	invalidFiscal := fmt.Sprintf(`{"orderId":%q,"method":"card","amount":26,"fiscal":{"documentType":"invoice","customer":{"documentType":"RUC","documentNumber":"20100047219","name":"Inválido"}}}`, order)
	f.expect(f.call(f.api.createPayment, "POST", invalidFiscal, nil, ""), 400)
	var count int
	if err := f.pool.QueryRow(ctx, `SELECT count(*) FROM payments WHERE order_id=$1`, order).Scan(&count); err != nil || count != 1 {
		t.Fatalf("failed fiscal request left a payment: %d %v", count, err)
	}
	// Omitting items after a split means pay every remaining product, with its own document.
	rest := fmt.Sprintf(`{"orderId":%q,"method":"card","amount":26,"fiscal":{"documentType":"receipt"}}`, order)
	last := f.call(f.api.createPayment, "POST", rest, nil, "items-last")
	f.expect(last, 201)
	var second struct {
		Items          []json.RawMessage           `json:"items"`
		FiscalDocument struct{ ID, Number string } `json:"fiscalDocument"`
	}
	if err := json.Unmarshal(last.Body.Bytes(), &second); err != nil || len(second.Items) != 2 || second.FiscalDocument.ID == charge.FiscalDocument.ID || second.FiscalDocument.Number == charge.FiscalDocument.Number {
		t.Fatalf("second individual document: %s %v", last.Body.String(), err)
	}
	var descriptions, total string
	if err := f.pool.QueryRow(ctx, `SELECT string_agg(description,',' ORDER BY description),(SELECT total::text FROM fiscal_documents WHERE id=$1) FROM fiscal_document_lines WHERE document_id=$1`, charge.FiscalDocument.ID).Scan(&descriptions, &total); err != nil || descriptions != "Arroz con pollo,Chicha morada" || total != "25.00" {
		t.Fatalf("first receipt includes another person's items: %s %s %v", descriptions, total, err)
	}
	if err := f.pool.QueryRow(ctx, `SELECT string_agg(description,',' ORDER BY description),(SELECT total::text FROM fiscal_documents WHERE id=$1) FROM fiscal_document_lines WHERE document_id=$1`, second.FiscalDocument.ID).Scan(&descriptions, &total); err != nil || descriptions != "Arroz chaufa,Inka Cola" || total != "26.00" {
		t.Fatalf("second receipt: %s %s %v", descriptions, total, err)
	}
	if err := f.pool.QueryRow(ctx, `SELECT completed_at IS NOT NULL FROM orders WHERE id=$1`, order).Scan(&complete); err != nil || !complete {
		t.Fatalf("final payment did not finish the table: %v", err)
	}
	detail := f.call(f.api.getPOSOrder, "GET", "", map[string]string{"id": order}, "")
	f.expect(detail, 200)
	var view struct {
		RemainingAmount string           `json:"remainingAmount"`
		FiscalDocument  *json.RawMessage `json:"fiscalDocument"`
		PayableItems    []struct {
			RemainingQty string `json:"remainingQty"`
		} `json:"payableItems"`
		Payments []struct {
			FiscalDocument *json.RawMessage `json:"fiscalDocument"`
			ReceiptSummary *json.RawMessage `json:"receiptSummary"`
		} `json:"payments"`
	}
	if err := json.Unmarshal(detail.Body.Bytes(), &view); err != nil || view.RemainingAmount != "0.00" || view.FiscalDocument != nil || len(view.PayableItems) != 4 {
		t.Fatalf("detail mixes individual documents: %s %v", detail.Body.String(), err)
	}
	for _, item := range view.PayableItems {
		if item.RemainingQty != "0.00" {
			t.Fatalf("paid item still selectable: %+v", item)
		}
	}
	for _, p := range view.Payments {
		if p.FiscalDocument == nil || p.ReceiptSummary == nil {
			t.Fatal("reprint lost individual document or tax summary")
		}
	}
}
func TestItemizedPaymentsConcurrentCashiersCannotChargeSameProduct(t *testing.T) {
	f := newItemPaymentFixture(t, false)
	order, items := f.order()
	body := fmt.Sprintf(`{"orderId":%q,"method":"card","amount":20,"items":[{"orderItemId":%q,"qty":"1"}]}`, order, items[0])
	var wg sync.WaitGroup
	results := make(chan *httptest.ResponseRecorder, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			results <- f.call(f.api.createPayment, "POST", body, nil, fmt.Sprintf("contending-%d", i))
		}(i)
	}
	wg.Wait()
	close(results)
	success, conflicts := 0, 0
	for response := range results {
		switch response.Code {
		case 201:
			success++
		case 409:
			conflicts++
		default:
			t.Fatalf("unexpected contention result: %d %s", response.Code, response.Body.String())
		}
	}
	if success != 1 || conflicts != 1 {
		t.Fatalf("same item charged twice: success=%d conflict=%d", success, conflicts)
	}
	var count int
	if err := f.pool.QueryRow(context.Background(), `SELECT count(*) FROM payment_items WHERE order_id=$1`, order).Scan(&count); err != nil || count != 1 {
		t.Fatalf("allocations: %d %v", count, err)
	}
}
func TestItemizedPaymentsRejectForeignLinesAndPreserveLegacyPartialPayments(t *testing.T) {
	f := newItemPaymentFixture(t, false)
	order, items := f.order()
	other, foreign := f.order()
	_ = other
	attack := fmt.Sprintf(`{"orderId":%q,"method":"card","amount":20,"items":[{"orderItemId":%q,"qty":"1"}]}`, order, foreign[0])
	f.expect(f.call(f.api.createPayment, "POST", attack, nil, ""), 409)
	ordinary := fmt.Sprintf(`{"orderId":%q,"method":"card","amount":10}`, order)
	f.expect(f.call(f.api.createPayment, "POST", ordinary, nil, ""), 201)
	selected := fmt.Sprintf(`{"orderId":%q,"method":"card","amount":20,"items":[{"orderItemId":%q,"qty":"1"}]}`, order, items[0])
	f.expect(f.call(f.api.createPayment, "POST", selected, nil, ""), 409)
	full := fmt.Sprintf(`{"orderId":%q,"method":"card","amount":41}`, order)
	f.expect(f.call(f.api.createPayment, "POST", full, nil, ""), 201)
}
