package httpapi

import (
	"context"
	"fmt"
	"github.com/foods-platform/foods-backend/internal/platform/idempotency"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

func TestPayAssociationRollbackAndConcurrentOperators(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	other := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()
	grantCashManagementForPaymentTest(t, api, s)
	var registerID, deviceID, noticeID string
	if err := pool.QueryRow(ctx, `INSERT INTO cash_registers(organization_id,location_id,name,created_by) VALUES($1,$2,'Atomicity cash',$3) RETURNING id`, s.OrganizationID, s.LocationID, s.UserID).Scan(&registerID); err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest("POST", "/test", strings.NewReader(fmt.Sprintf(`{"cashRegisterId":%q,"openingAmount":0}`, registerID)))
	r = r.WithContext(context.WithValue(ctx, scopeKey{}, s))
	w := httptest.NewRecorder()
	api.openCashShift(w, r)
	if w.Code != 201 {
		t.Fatalf("shift: %d %s", w.Code, w.Body.String())
	}
	if err := pool.QueryRow(ctx, `INSERT INTO pay_devices(organization_id,location_id,name,platform,token_hash) VALUES($1,$2,'Synthetic detector','ANDROID',decode(replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''),'hex')) RETURNING id`, s.OrganizationID, s.LocationID).Scan(&deviceID); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { pool.Exec(ctx, `DELETE FROM pay_devices WHERE id=$1`, deviceID) })
	if err := pool.QueryRow(ctx, `INSERT INTO pay_notifications(organization_id,location_id,device_id,provider,event_key,amount,currency,occurred_at) VALUES($1,$2,$3,'yape','atomicity-event',10,'PEN',now()) RETURNING id`, s.OrganizationID, s.LocationID, deviceID).Scan(&noticeID); err != nil {
		t.Fatal(err)
	}
	orders := make([]string, 2)
	for i := range orders {
		if err := pool.QueryRow(ctx, `INSERT INTO orders(organization_id,location_id,channel,status,subtotal,total,created_by) VALUES($1,$2,'mostrador','listo',100,100,$3) RETURNING id`, s.OrganizationID, s.LocationID, s.UserID).Scan(&orders[i]); err != nil {
			t.Fatal(err)
		}
	}
	associate := func(actor scope, orderID string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "/test", strings.NewReader(fmt.Sprintf(`{"orderId":%q,"method":"yape"}`, orderID)))
		r.SetPathValue("id", noticeID)
		r = r.WithContext(context.WithValue(ctx, scopeKey{}, actor))
		w := httptest.NewRecorder()
		api.handlers.PayDetect.AssociateNotification(w, r)
		return w
	}
	if w := associate(other, orders[0]); w.Code != 404 {
		t.Fatalf("tenant isolation: %d", w.Code)
	}
	if _, err := pool.Exec(ctx, `CREATE OR REPLACE FUNCTION hardening_reject_pay_link() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id::text=TG_ARGV[0] AND NEW.status='associated' THEN RAISE EXCEPTION 'simulated link failure'; END IF; RETURN NEW; END $$`); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		pool.Exec(ctx, `DROP TRIGGER IF EXISTS hardening_reject_pay_link ON pay_notifications`)
		pool.Exec(ctx, `DROP FUNCTION IF EXISTS hardening_reject_pay_link()`)
	})
	if _, err := pool.Exec(ctx, fmt.Sprintf(`CREATE TRIGGER hardening_reject_pay_link BEFORE UPDATE ON pay_notifications FOR EACH ROW EXECUTE FUNCTION hardening_reject_pay_link('%s')`, noticeID)); err != nil {
		t.Fatal(err)
	}
	if w := associate(s, orders[0]); w.Code < 500 {
		t.Fatalf("injected failure: %d %s", w.Code, w.Body.String())
	}
	var count int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM payments WHERE organization_id=$1`, s.OrganizationID).Scan(&count); err != nil || count != 0 {
		t.Fatalf("orphan charge: %d %v", count, err)
	}
	if _, err := pool.Exec(ctx, `DROP TRIGGER hardening_reject_pay_link ON pay_notifications`); err != nil {
		t.Fatal(err)
	}
	start := make(chan struct{})
	results := make(chan int, 50)
	var wg sync.WaitGroup
	for i := range 50 {
		wg.Add(1)
		go func(i int) { defer wg.Done(); <-start; results <- associate(s, orders[i%2]).Code }(i)
	}
	close(start)
	wg.Wait()
	close(results)
	winners := 0
	for status := range results {
		if status == 200 {
			winners++
		} else if status != 409 {
			t.Fatalf("concurrent status=%d", status)
		}
	}
	if winners != 1 {
		t.Fatalf("associations=%d", winners)
	}
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM payments WHERE organization_id=$1`, s.OrganizationID).Scan(&count); err != nil || count != 1 {
		t.Fatalf("charges=%d err=%v", count, err)
	}
	if w := associate(s, orders[0]); w.Code != 409 {
		t.Fatalf("repeated association status=%d", w.Code)
	}
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM pay_notifications n JOIN payments p ON p.id=n.payment_id AND p.organization_id=n.organization_id AND p.location_id=n.location_id AND p.order_id=n.order_id WHERE n.id=$1`, noticeID).Scan(&count); err != nil || count != 1 {
		t.Fatalf("link consistency=%d err=%v", count, err)
	}
	// Card payments are independent of detected Yape/Plin notifications.
	pay := func(key string, amount int) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "/test", strings.NewReader(fmt.Sprintf(`{"orderId":%q,"method":"card","amount":%d}`, orders[0], amount)))
		r = r.WithContext(idempotency.WithKey(context.WithValue(ctx, scopeKey{}, s), key))
		w := httptest.NewRecorder()
		api.createPayment(w, r)
		return w
	}
	for range 2 {
		if w := pay("partial-card-1", 5); w.Code != 201 {
			t.Fatalf("card replay: %d %s", w.Code, w.Body.String())
		}
	}
	if w := pay("partial-card-1", 6); w.Code != 409 {
		t.Fatalf("payload reuse: %d", w.Code)
	}
	if w := pay("partial-card-2", 5); w.Code != 201 {
		t.Fatalf("second legitimate partial: %d %s", w.Code, w.Body.String())
	}
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM payments WHERE organization_id=$1`, s.OrganizationID).Scan(&count); err != nil || count != 3 {
		t.Fatalf("partial card effects=%d err=%v", count, err)
	}

}
