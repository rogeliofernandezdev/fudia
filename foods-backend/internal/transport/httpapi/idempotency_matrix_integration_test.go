package httpapi

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/foods-platform/foods-backend/internal/platform/idempotency"
	"github.com/jackc/pgx/v5/pgxpool"
)

// idempotentRequest calls a handler as actor; key travels like the
// Idempotency-Key header after the session middleware validated it.
func idempotentRequest(handler http.HandlerFunc, actor scope, id, key, body string) *httptest.ResponseRecorder {
	r := httptest.NewRequest("POST", "/", strings.NewReader(body))
	if id != "" {
		r.SetPathValue("id", id)
	}
	ctx := context.WithValue(r.Context(), scopeKey{}, actor)
	if key != "" {
		ctx = idempotency.WithKey(ctx, key)
	}
	w := httptest.NewRecorder()
	handler(w, r.WithContext(ctx))
	return w
}

// failOperationKey makes the commit of every operation using key fail, after
// the business effects were written, until release is called.
func failOperationKey(t *testing.T, pool *pgxpool.Pool, key string) (release func()) {
	t.Helper()
	ctx := context.Background()
	if _, err := pool.Exec(ctx, `CREATE TABLE IF NOT EXISTS hardening_failing_operation_keys(key_hash text PRIMARY KEY);
	CREATE OR REPLACE FUNCTION hardening_fail_operation_key() RETURNS trigger LANGUAGE plpgsql AS $$
	BEGIN IF EXISTS (SELECT 1 FROM hardening_failing_operation_keys WHERE key_hash=NEW.key_hash) THEN RAISE EXCEPTION 'simulated commit failure'; END IF; RETURN NEW; END $$;
	DROP TRIGGER IF EXISTS hardening_fail_operation_key ON operation_requests;
	CREATE TRIGGER hardening_fail_operation_key BEFORE UPDATE ON operation_requests FOR EACH ROW EXECUTE FUNCTION hardening_fail_operation_key()`); err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256([]byte(key))
	hash := hex.EncodeToString(sum[:])
	if _, err := pool.Exec(ctx, `INSERT INTO hardening_failing_operation_keys VALUES($1)`, hash); err != nil {
		t.Fatal(err)
	}
	return func() {
		if _, err := pool.Exec(ctx, `DELETE FROM hardening_failing_operation_keys WHERE key_hash=$1`, hash); err != nil {
			t.Fatal(err)
		}
	}
}

type idempotentWrite struct {
	name string
	// send performs the write; variant 1 changes the payload of variant 0.
	send    func(key string, variant int) *httptest.ResponseRecorder
	effects func() int
	ok      int
	// replay is the status of a recovered result when it differs from ok
	// (body-key journals answer 200 with "idempotent":true).
	replay int
	// variants is false for actions without a body: the payload cannot change.
	variants bool
	// repeat is true when a new key legitimately repeats the effect
	// (partial payments, new rounds, another entry).
	repeat bool
}

// checkIdempotentWrite proves, on a real database: a failed commit does not
// consume the key; 20 concurrent requests with one key make one effect and one
// answer; a replay returns the original snapshot; other data with the same key
// is rejected without effect; and a new key behaves as a new intent.
func checkIdempotentWrite(t *testing.T, pool *pgxpool.Pool, c idempotentWrite) {
	t.Helper()
	key := fmt.Sprintf("%s-%d", c.name, time.Now().UnixNano())
	base := c.effects()
	release := failOperationKey(t, pool, key)
	if w := c.send(key, 0); w.Code < 500 {
		t.Fatalf("%s: injected commit failure answered %d %s", c.name, w.Code, w.Body.String())
	}
	release()
	if got := c.effects(); got != base {
		t.Fatalf("%s: rollback kept %d effects", c.name, got-base)
	}
	const contenders = 20
	responses := make([]*httptest.ResponseRecorder, contenders)
	start := make(chan struct{})
	var wg sync.WaitGroup
	for i := range responses {
		wg.Add(1)
		go func(i int) { defer wg.Done(); <-start; responses[i] = c.send(key, 0) }(i)
	}
	close(start)
	wg.Wait()
	var original *httptest.ResponseRecorder
	for _, w := range responses {
		if w.Code == c.ok && (original == nil || c.replay == 0) {
			if original != nil && w.Body.String() != original.Body.String() {
				t.Fatalf("%s: concurrent answers differ:\n%s\n%s", c.name, original.Body.String(), w.Body.String())
			}
			original = w
			continue
		}
		if c.replay == 0 || w.Code != c.replay {
			t.Fatalf("%s: concurrent answer %d %s", c.name, w.Code, w.Body.String())
		}
	}
	if original == nil {
		t.Fatalf("%s: no original answer", c.name)
	}
	if got := c.effects(); got != base+1 {
		t.Fatalf("%s: %d concurrent requests made %d effects", c.name, contenders, got-base)
	}
	replayCode := c.ok
	if c.replay != 0 {
		replayCode = c.replay
	}
	if w := c.send(key, 0); w.Code != replayCode || (c.replay == 0 && w.Body.String() != original.Body.String()) {
		t.Fatalf("%s: replay %d %s, original %s", c.name, w.Code, w.Body.String(), original.Body.String())
	}
	if c.variants {
		if w := c.send(key, 1); w.Code != 409 || !strings.Contains(w.Body.String(), "idempotency_payload_conflict") {
			t.Fatalf("%s: other payload with the same key: %d %s", c.name, w.Code, w.Body.String())
		}
	}
	if got := c.effects(); got != base+1 {
		t.Fatalf("%s: replay or conflict added %d effects", c.name, got-base-1)
	}
	next := c.send(key+"-next", 0)
	if strings.Contains(next.Body.String(), "idempotency_payload_conflict") {
		t.Fatalf("%s: a new key collided: %s", c.name, next.Body.String())
	}
	if c.repeat {
		if next.Code != c.ok || c.effects() != base+2 {
			t.Fatalf("%s: a new key must repeat the effect: %d %s", c.name, next.Code, next.Body.String())
		}
	} else if c.effects() != base+1 {
		t.Fatalf("%s: a new key repeated a single-use effect: %d %s", c.name, next.Code, next.Body.String())
	}
}

func countRows(t *testing.T, pool *pgxpool.Pool, query string, args ...any) int {
	t.Helper()
	var n int
	if err := pool.QueryRow(context.Background(), query, args...).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func decodeID(t *testing.T, w *httptest.ResponseRecorder) string {
	t.Helper()
	var out struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil || out.ID == "" {
		t.Fatalf("decode id: %d %s", w.Code, w.Body.String())
	}
	return out.ID
}

func TestIdempotencyMatrixOrders(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()
	grantCashManagementForPaymentTest(t, api, s)
	product := func(owner scope) string {
		var id string
		if err := pool.QueryRow(ctx, `INSERT INTO products(organization_id,sku,name,price) VALUES($1,$2,'Lomo saltado',30) RETURNING id`, owner.OrganizationID, fmt.Sprintf("IDEM-%d", time.Now().UnixNano())).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	dish := product(s)
	createBody := func(productID string, qty int) string {
		return fmt.Sprintf(`{"channel":"mostrador","customerName":"Rosa idempotente","items":[{"productId":%q,"qty":%d}]}`, productID, qty)
	}
	newOrder := func(productID string, qty int) string {
		w := idempotentRequest(api.createOrder, s, "", "", createBody(productID, qty))
		if w.Code != 201 {
			t.Fatalf("order: %d %s", w.Code, w.Body.String())
		}
		return decodeID(t, w)
	}
	audits := func(orderID string, actions ...string) func() int {
		return func() int {
			return countRows(t, pool, `SELECT count(*) FROM audit_log WHERE entity_id=$1 AND action=ANY($2)`, orderID, actions)
		}
	}
	checkIdempotentWrite(t, pool, idempotentWrite{name: "orders-create", ok: 201, variants: true, repeat: true,
		send: func(key string, v int) *httptest.ResponseRecorder {
			return idempotentRequest(api.createOrder, s, "", key, createBody(dish, 1+v))
		},
		effects: func() int {
			return countRows(t, pool, `SELECT count(*) FROM orders WHERE organization_id=$1 AND customer_name='Rosa idempotente'`, s.OrganizationID)
		}})

	// The same key from another actor or another company is another intent.
	var waiter string
	if err := pool.QueryRow(ctx, `INSERT INTO users(organization_id,email,full_name,password_hash) VALUES($1,$2,'Otro actor','test') RETURNING id`, s.OrganizationID, fmt.Sprintf("idem-%d@example.test", time.Now().UnixNano())).Scan(&waiter); err != nil {
		t.Fatal(err)
	}
	other := s
	other.UserID = waiter
	foreign := seedInventoryScope(t, pool)
	shared := fmt.Sprintf("shared-key-%d", time.Now().UnixNano())
	first := idempotentRequest(api.createOrder, s, "", shared, createBody(dish, 1))
	second := idempotentRequest(api.createOrder, other, "", shared, createBody(dish, 1))
	third := idempotentRequest(api.createOrder, foreign, "", shared, createBody(product(foreign), 1))
	if first.Code != 201 || second.Code != 201 || third.Code != 201 {
		t.Fatalf("shared key across actors: %d %d %d", first.Code, second.Code, third.Code)
	}
	if a, b, c := decodeID(t, first), decodeID(t, second), decodeID(t, third); a == b || a == c || b == c {
		t.Fatalf("the same key returned another actor's order: %s %s %s", a, b, c)
	}

	editable := newOrder(dish, 1)
	checkIdempotentWrite(t, pool, idempotentWrite{name: "orders-update", ok: 200, variants: true, repeat: true,
		send: func(key string, v int) *httptest.ResponseRecorder {
			return idempotentRequest(api.updateOrder, s, editable, key, fmt.Sprintf(`{"customerName":"Rosa idempotente","items":[{"productId":%q,"qty":%d}]}`, dish, 2+v))
		},
		effects: audits(editable, "updated")})

	// Cancelling reverses the daily portions once.
	portions := seedPortionAvailability(t, pool, s, 10, 0)
	cancellable := newOrder(portions, 2)
	if _, sold, _ := readDailyAvailability(t, pool, s, portions); sold != 2 {
		t.Fatalf("sold portions: %d", sold)
	}
	checkIdempotentWrite(t, pool, idempotentWrite{name: "orders-cancel", ok: 200, variants: true,
		send: func(key string, v int) *httptest.ResponseRecorder {
			return idempotentRequest(api.updateOrderStatus, s, cancellable, key, map[int]string{0: `{"status":"cancelado"}`, 1: `{"status":"confirmado"}`}[v])
		},
		effects: func() int { _, sold, _ := readDailyAvailability(t, pool, s, portions); return (2 - sold) / 2 }})

	unsent := newOrder(dish, 1)
	checkIdempotentWrite(t, pool, idempotentWrite{name: "orders-send", ok: 200,
		send: func(key string, _ int) *httptest.ResponseRecorder {
			return idempotentRequest(api.sendOrder, s, unsent, key, "")
		},
		effects: audits(unsent, "order.sent", "status_updated")})

	var registerID, tableID, salon string
	if err := pool.QueryRow(ctx, `INSERT INTO cash_registers(organization_id,location_id,name,created_by) VALUES($1,$2,'Caja idempotente',$3) RETURNING id`, s.OrganizationID, s.LocationID, s.UserID).Scan(&registerID); err != nil {
		t.Fatal(err)
	}
	if w := idempotentRequest(api.openCashShift, s, "", "", fmt.Sprintf(`{"cashRegisterId":%q,"openingAmount":0}`, registerID)); w.Code != 201 {
		t.Fatalf("open shift: %d %s", w.Code, w.Body.String())
	}
	if err := pool.QueryRow(ctx, `INSERT INTO tables(organization_id,location_id,name,seats,zone,qr_token) VALUES($1,$2,'Mesa idempotente',4,'Principal',md5(random()::text||clock_timestamp()::text)) RETURNING id`, s.OrganizationID, s.LocationID).Scan(&tableID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO orders(organization_id,location_id,code,channel,status,total,table_id,created_by) VALUES($1,$2,'PED-IDEM','salon','listo',25,$3,$4) RETURNING id`, s.OrganizationID, s.LocationID, tableID, s.UserID).Scan(&salon); err != nil {
		t.Fatal(err)
	}
	if w := idempotentRequest(api.updateOrderStatus, s, salon, "", `{"status":"entregado"}`); w.Code != 200 {
		t.Fatalf("deliver: %d %s", w.Code, w.Body.String())
	}
	checkIdempotentWrite(t, pool, idempotentWrite{name: "orders-bill-close", ok: 200,
		send: func(key string, _ int) *httptest.ResponseRecorder {
			return idempotentRequest(api.closeOrderBill, s, salon, key, "")
		},
		// Closing an already closed bill again is harmless; the effect is the closure.
		effects: func() int {
			return countRows(t, pool, `SELECT count(*) FROM orders WHERE id=$1 AND bill_closed_at IS NOT NULL`, salon)
		}})

	var counter string
	if err := pool.QueryRow(ctx, `INSERT INTO orders(organization_id,location_id,channel,status,subtotal,total,created_by) VALUES($1,$2,'mostrador','listo',10,10,$3) RETURNING id`, s.OrganizationID, s.LocationID, s.UserID).Scan(&counter); err != nil {
		t.Fatal(err)
	}
	if w := idempotentRequest(api.createPayment, s, "", "", fmt.Sprintf(`{"orderId":%q,"method":"card","amount":10}`, counter)); w.Code != 201 {
		t.Fatalf("pay: %d %s", w.Code, w.Body.String())
	}
	checkIdempotentWrite(t, pool, idempotentWrite{name: "orders-complete", ok: 204,
		send: func(key string, _ int) *httptest.ResponseRecorder {
			return idempotentRequest(api.completePaidOrder, s, counter, key, "")
		},
		effects: audits(counter, "order.completed")})
}

func TestIdempotencyMatrixCashAndPayments(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()
	grantCashManagementForPaymentTest(t, api, s)
	if _, err := pool.Exec(ctx, `UPDATE locations SET timezone='America/Lima' WHERE id=$1`, s.LocationID); err != nil {
		t.Fatal(err)
	}
	var registerID string
	if err := pool.QueryRow(ctx, `INSERT INTO cash_registers(organization_id,location_id,name,created_by) VALUES($1,$2,'Caja matriz',$3) RETURNING id`, s.OrganizationID, s.LocationID, s.UserID).Scan(&registerID); err != nil {
		t.Fatal(err)
	}
	shifts := func() int {
		return countRows(t, pool, `SELECT count(*) FROM cash_shifts WHERE cash_register_id=$1`, registerID)
	}
	checkIdempotentWrite(t, pool, idempotentWrite{name: "cash-open", ok: 201, variants: true, effects: shifts,
		send: func(key string, v int) *httptest.ResponseRecorder {
			return idempotentRequest(api.openCashShift, s, "", key, fmt.Sprintf(`{"cashRegisterId":%q,"openingAmount":%d}`, registerID, 100+v))
		}})
	var shiftID string
	if err := pool.QueryRow(ctx, `SELECT id FROM cash_shifts WHERE cash_register_id=$1 AND status='open'`, registerID).Scan(&shiftID); err != nil {
		t.Fatal(err)
	}
	checkIdempotentWrite(t, pool, idempotentWrite{name: "cash-movement", ok: 201, variants: true, repeat: true,
		send: func(key string, v int) *httptest.ResponseRecorder {
			return idempotentRequest(api.createCashMovement, s, shiftID, key, fmt.Sprintf(`{"movementType":"income","amount":%d,"reason":"Sencillo idempotente"}`, 5+v))
		},
		effects: func() int {
			return countRows(t, pool, `SELECT count(*) FROM cash_movements WHERE shift_id=$1 AND reason='Sencillo idempotente'`, shiftID)
		}})

	var orderID string
	if err := pool.QueryRow(ctx, `INSERT INTO orders(organization_id,location_id,channel,status,subtotal,total,created_by) VALUES($1,$2,'mostrador','listo',100,100,$3) RETURNING id`, s.OrganizationID, s.LocationID, s.UserID).Scan(&orderID); err != nil {
		t.Fatal(err)
	}
	// Each partial payment is a new intent; 20 concurrent copies of one are one charge.
	checkIdempotentWrite(t, pool, idempotentWrite{name: "payments", ok: 201, variants: true, repeat: true,
		send: func(key string, v int) *httptest.ResponseRecorder {
			return idempotentRequest(api.createPayment, s, "", key, fmt.Sprintf(`{"orderId":%q,"method":"card","amount":%d}`, orderID, 5+v))
		},
		effects: func() int { return countRows(t, pool, `SELECT count(*) FROM payments WHERE order_id=$1`, orderID) }})

	var reservationID string
	if err := pool.QueryRow(ctx, `INSERT INTO reservations(organization_id,location_id,customer_name,starts_at,guests,status,tolerance_minutes,deposit_amount)
		VALUES($1,$2,'Garantía idempotente',((now() AT TIME ZONE 'America/Lima')::date+time '23:00') AT TIME ZONE 'America/Lima',2,'confirmed',15,50) RETURNING id`, s.OrganizationID, s.LocationID).Scan(&reservationID); err != nil {
		t.Fatal(err)
	}
	deposits := func() int {
		return countRows(t, pool, `SELECT count(*) FROM payments WHERE organization_id=$1 AND order_id IS NULL`, s.OrganizationID)
	}
	checkIdempotentWrite(t, pool, idempotentWrite{name: "deposit-charge", ok: 201, variants: true, effects: deposits,
		send: func(key string, v int) *httptest.ResponseRecorder {
			return idempotentRequest(api.chargeReservationDeposit, s, reservationID, key, map[int]string{0: `{"method":"card","reference":""}`, 1: `{"method":"cash","reference":""}`}[v])
		}})
	checkIdempotentWrite(t, pool, idempotentWrite{name: "deposit-refund", ok: 204,
		send: func(key string, _ int) *httptest.ResponseRecorder {
			return idempotentRequest(api.refundReservationDeposit, s, reservationID, key, "")
		},
		effects: func() int {
			return countRows(t, pool, `SELECT count(*) FROM payment_refunds WHERE organization_id=$1`, s.OrganizationID)
		}})

	checkIdempotentWrite(t, pool, idempotentWrite{name: "cash-close", ok: 200, variants: true,
		send: func(key string, v int) *httptest.ResponseRecorder {
			return idempotentRequest(api.closeCashShift, s, shiftID, key, fmt.Sprintf(`{"countedAmount":%d,"note":"Cierre idempotente"}`, 110+v))
		},
		effects: func() int {
			return countRows(t, pool, `SELECT count(*) FROM cash_shifts WHERE id=$1 AND status='closed'`, shiftID)
		}})
}

func TestIdempotencyMatrixBackOffice(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()
	nonce := time.Now().UnixNano()

	category := idempotentRequest(api.createExpenseCategory, s, "", "", `{"name":"Servicios idempotentes"}`)
	if category.Code != 201 {
		t.Fatalf("category: %d %s", category.Code, category.Body.String())
	}
	categoryID := decodeID(t, category)
	expenses := func() int {
		return countRows(t, pool, `SELECT count(*) FROM expenses WHERE organization_id=$1 AND description='Internet idempotente'`, s.OrganizationID)
	}
	checkIdempotentWrite(t, pool, idempotentWrite{name: "expense-create", ok: 201, variants: true, repeat: true, effects: expenses,
		send: func(key string, v int) *httptest.ResponseRecorder {
			return idempotentRequest(api.createExpense, s, "", key, fmt.Sprintf(`{"categoryId":%q,"description":"Internet idempotente","amount":"%d.90","paymentMethod":"yape","businessDate":"2026-11-29"}`, categoryID, 89+v))
		}})
	var expenseID string
	if err := pool.QueryRow(ctx, `SELECT id FROM expenses WHERE organization_id=$1 ORDER BY created_at LIMIT 1`, s.OrganizationID).Scan(&expenseID); err != nil {
		t.Fatal(err)
	}
	// A replayed void returns the voided expense instead of expense_already_void.
	checkIdempotentWrite(t, pool, idempotentWrite{name: "expense-void", ok: 200, variants: true,
		send: func(key string, v int) *httptest.ResponseRecorder {
			return idempotentRequest(api.voidExpense, s, expenseID, key, map[int]string{0: `{"reason":"Registro duplicado"}`, 1: `{"reason":"Otro motivo"}`}[v])
		},
		effects: func() int {
			return countRows(t, pool, `SELECT count(*) FROM expenses WHERE id=$1 AND status='void'`, expenseID)
		}})

	var itemID, presentationID, supplierID, loc2 string
	if err := pool.QueryRow(ctx, `INSERT INTO inventory_items(organization_id,sku,name,unit,minimum_stock,active) VALUES($1,$2,$3,'und',0,true) RETURNING id`, s.OrganizationID, fmt.Sprintf("IDEM-%d", nonce), fmt.Sprintf("Artículo idempotente %d", nonce)).Scan(&itemID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO inventory_presentations(organization_id,inventory_item_id,presentation_type,units_per_presentation) VALUES($1,$2,'unit',1) RETURNING id`, s.OrganizationID, itemID).Scan(&presentationID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO locations(organization_id,name,code,address) VALUES($1,'Destino idempotente',$2,'') RETURNING id`, s.OrganizationID, fmt.Sprintf("I%d", nonce%1000000)).Scan(&loc2); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO stock_balances(organization_id,location_id,inventory_item_id,quantity,average_unit_cost) VALUES($1,$2,$3,100,2),($1,$4,$3,0,0)`, s.OrganizationID, s.LocationID, itemID, loc2); err != nil {
		t.Fatal(err)
	}
	checkIdempotentWrite(t, pool, idempotentWrite{name: "inventory-entry", ok: 201, variants: true, repeat: true,
		send: func(key string, v int) *httptest.ResponseRecorder {
			return idempotentRequest(api.createInventoryEntry, s, "", key, fmt.Sprintf(`{"inventoryItemId":%q,"unit":"und","quantity":%d,"unitCost":2}`, itemID, 10+v))
		},
		effects: func() int {
			return countRows(t, pool, `SELECT count(*) FROM inventory_entries WHERE organization_id=$1`, s.OrganizationID)
		}})
	checkIdempotentWrite(t, pool, idempotentWrite{name: "inventory-adjustment", ok: 201, variants: true, repeat: true,
		send: func(key string, v int) *httptest.ResponseRecorder {
			return idempotentRequest(api.createInventoryAdjustment, s, "", key, fmt.Sprintf(`{"inventoryItemId":%q,"movementType":"exit","reason":"waste","quantity":%d}`, itemID, 1+v))
		},
		effects: func() int {
			return countRows(t, pool, `SELECT count(*) FROM inventory_adjustments WHERE organization_id=$1`, s.OrganizationID)
		}})
	checkIdempotentWrite(t, pool, idempotentWrite{name: "inventory-transfer", ok: 201, replay: 200, variants: true, repeat: true,
		send: func(key string, v int) *httptest.ResponseRecorder {
			return idempotentRequest(api.createInventoryTransfer, s, "", key, fmt.Sprintf(`{"toLocationId":%q,"items":[{"inventoryItemId":%q,"quantity":%d}]}`, loc2, itemID, 1+v))
		},
		effects: func() int {
			return countRows(t, pool, `SELECT count(*) FROM inventory_transfers WHERE organization_id=$1`, s.OrganizationID)
		}})

	if err := pool.QueryRow(ctx, `INSERT INTO suppliers(organization_id,tax_id,name) VALUES($1,$2,$3) RETURNING id`, s.OrganizationID, fmt.Sprintf("%011d", nonce%100000000000), fmt.Sprintf("Proveedor idempotente %d", nonce)).Scan(&supplierID); err != nil {
		t.Fatal(err)
	}
	purchase := func(status string) (string, string) {
		var orderID, lineID string
		if err := pool.QueryRow(ctx, `INSERT INTO purchase_orders(organization_id,location_id,supplier_id,number,status,total,approved_at) VALUES($1,$2,$3,$4,$5,40,CASE WHEN $5='approved' THEN now() END) RETURNING id`, s.OrganizationID, s.LocationID, supplierID, fmt.Sprintf("OC-IDEM-%d", time.Now().UnixNano()), status).Scan(&orderID); err != nil {
			t.Fatal(err)
		}
		if err := pool.QueryRow(ctx, `INSERT INTO purchase_order_items(organization_id,purchase_order_id,inventory_item_id,presentation_id,quantity,presentation_type,units_per_presentation,unit_cost) VALUES($1,$2,$3,$4,10,'unit',1,4) RETURNING id`, s.OrganizationID, orderID, itemID, presentationID).Scan(&lineID); err != nil {
			t.Fatal(err)
		}
		return orderID, lineID
	}
	pending, _ := purchase("pending_approval")
	checkIdempotentWrite(t, pool, idempotentWrite{name: "purchase-approve", ok: 204,
		send: func(key string, _ int) *httptest.ResponseRecorder {
			return idempotentRequest(api.approvePurchaseOrder, s, pending, key, "")
		},
		effects: func() int {
			return countRows(t, pool, `SELECT count(*) FROM purchase_orders WHERE id=$1 AND status='approved'`, pending)
		}})
	approved, line := purchase("approved")
	checkIdempotentWrite(t, pool, idempotentWrite{name: "purchase-receive", ok: 201, replay: 200, variants: true, repeat: true,
		send: func(key string, v int) *httptest.ResponseRecorder {
			return idempotentRequest(api.receivePurchaseOrder, s, approved, key, fmt.Sprintf(`{"items":[{"purchaseOrderItemId":%q,"quantity":%d}]}`, line, 2+v))
		},
		effects: func() int {
			return countRows(t, pool, `SELECT count(*) FROM purchase_receipts WHERE purchase_order_id=$1`, approved)
		}})
	var receiptItemID, receiptID string
	if err := pool.QueryRow(ctx, `SELECT ri.id,ri.purchase_receipt_id FROM purchase_receipt_items ri JOIN purchase_receipts r ON r.id=ri.purchase_receipt_id WHERE r.purchase_order_id=$1 ORDER BY r.created_at LIMIT 1`, approved).Scan(&receiptItemID, &receiptID); err != nil {
		t.Fatal(err)
	}
	checkIdempotentWrite(t, pool, idempotentWrite{name: "purchase-return", ok: 201, replay: 200, variants: true, repeat: true,
		send: func(key string, v int) *httptest.ResponseRecorder {
			return idempotentRequest(api.createPurchaseReturn, s, receiptID, key, fmt.Sprintf(`{"kind":"supplier_return","reason":"mercadería defectuosa","items":[{"purchaseReceiptItemId":%q,"quantity":0.%d}]}`, receiptItemID, 5+v))
		},
		effects: func() int {
			return countRows(t, pool, `SELECT count(*) FROM purchase_returns WHERE organization_id=$1`, s.OrganizationID)
		}})

	starts := time.Now().UTC().Add(3 * time.Hour).Truncate(time.Minute).Format(time.RFC3339)
	reservationBody := func(name string, guests int) string {
		return fmt.Sprintf(`{"customerName":%q,"startsAt":%q,"guests":%d}`, name, starts, guests)
	}
	checkIdempotentWrite(t, pool, idempotentWrite{name: "reservation-create", ok: 201, variants: true, repeat: true,
		send: func(key string, v int) *httptest.ResponseRecorder {
			return idempotentRequest(api.createReservation, s, "", key, reservationBody("Reserva idempotente", 2+v))
		},
		effects: func() int {
			return countRows(t, pool, `SELECT count(*) FROM reservations WHERE organization_id=$1 AND customer_name='Reserva idempotente'`, s.OrganizationID)
		}})
	var reservationID string
	if err := pool.QueryRow(ctx, `SELECT id FROM reservations WHERE organization_id=$1 ORDER BY created_at LIMIT 1`, s.OrganizationID).Scan(&reservationID); err != nil {
		t.Fatal(err)
	}
	checkIdempotentWrite(t, pool, idempotentWrite{name: "reservation-update", ok: 200, variants: true, repeat: true,
		send: func(key string, v int) *httptest.ResponseRecorder {
			return idempotentRequest(api.updateReservation, s, reservationID, key, reservationBody("Reserva idempotente", 4+v))
		},
		effects: func() int {
			return countRows(t, pool, `SELECT count(*) FROM audit_log WHERE entity_id=$1 AND action='reservation.updated'`, reservationID)
		}})
}
