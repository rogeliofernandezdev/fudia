package httpapi

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

// Dos teléfonos del mismo local con la misma cuenta de Yape/Plin reportan el
// mismo pago real con claves distintas: Caja ve un solo pago asociable, la
// copia queda descartada y enlazada, los pagos distintos del mismo monto y
// remitente se conservan, el aviso de la campana se escribe con el reporte y
// un cobro real se liga a lo sumo a una notificación.
func TestPayDetectCrossDeviceDuplicates(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()
	handler := api.handlers.PayDetect
	grantCashManagementForPaymentTest(t, api, s)
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM pay_devices WHERE organization_id=$1`, s.OrganizationID)
	})

	device := func(name string) string {
		t.Helper()
		token := strings.Repeat(name[:1], 64)
		sum := sha256.Sum256([]byte(token))
		if _, err := pool.Exec(ctx, `INSERT INTO pay_devices(organization_id,location_id,name,platform,token_hash,token_suffix) VALUES($1,$2,$3,'ANDROID',$4,'test')`, s.OrganizationID, s.LocationID, name, sum[:]); err != nil {
			t.Fatal(err)
		}
		return token
	}
	phoneA, phoneB := device("a-phone"), device("b-phone")
	base := time.Date(2026, 11, 29, 13, 0, 0, 0, time.UTC)
	type event struct {
		key, sender, operation string
		amount                 float64
		at                     time.Duration
	}
	report := func(token string, events ...event) map[string]string {
		t.Helper()
		payload := []map[string]any{}
		for _, e := range events {
			payload = append(payload, map[string]any{"provider": "yape", "eventKey": "com.bcp.innovacxion.yapeapp:" + e.key, "senderName": e.sender,
				"amount": e.amount, "occurredAt": base.Add(e.at).Format(time.RFC3339), "operationNumber": e.operation})
		}
		body, _ := json.Marshal(map[string]any{"events": payload})
		req := httptest.NewRequest("POST", "/v1/mobile/notifications", bytes.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+token)
		rec := httptest.NewRecorder()
		handler.DeviceAuth(http.HandlerFunc(handler.Report)).ServeHTTP(rec, req)
		if rec.Code != 200 {
			t.Fatalf("report: %d %s", rec.Code, rec.Body.String())
		}
		var out struct {
			Events []struct{ EventKey, Status string }
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		statuses := map[string]string{}
		for _, e := range out.Events {
			statuses[strings.TrimPrefix(e.EventKey, "com.bcp.innovacxion.yapeapp:")] = e.Status
		}
		return statuses
	}
	originalOf := func(key string) string {
		t.Helper()
		var original string
		if err := pool.QueryRow(ctx, `SELECT COALESCE((SELECT o.event_key FROM pay_notifications o WHERE o.id=n.duplicate_of),'') FROM pay_notifications n WHERE n.organization_id=$1 AND n.event_key=$2`,
			s.OrganizationID, "com.bcp.innovacxion.yapeapp:"+key).Scan(&original); err != nil {
			t.Fatalf("%s: %v", key, err)
		}
		return strings.TrimPrefix(original, "com.bcp.innovacxion.yapeapp:")
	}

	// 1. Same payment from both phones (accents and spacing differ): the second
	// copy is accepted by the device and linked to the first.
	if out := report(phoneA, event{key: "a-1", sender: "Rosa Quíspe", amount: 25, at: 0}); out["a-1"] != "registered" {
		t.Fatalf("phone A: %v", out)
	}
	if out := report(phoneB, event{key: "b-1", sender: "ROSA  QUISPE", amount: 25, at: 20 * time.Second}); out["b-1"] != "duplicate" || originalOf("b-1") != "a-1" {
		t.Fatalf("phone B copy: %v original=%q", out, originalOf("b-1"))
	}
	// The device retry of the copy stays duplicate.
	if out := report(phoneB, event{key: "b-1", sender: "ROSA  QUISPE", amount: 25, at: 20 * time.Second}); out["b-1"] != "duplicate" {
		t.Fatalf("retry: %v", out)
	}

	// 2. Two distinct payments of the same amount and sender, seen by both
	// phones in any order, are paired one to one by time.
	report(phoneA, event{key: "a-2", sender: "Luis Paz", amount: 10, at: 60 * time.Second}, event{key: "a-3", sender: "Luis Paz", amount: 10, at: 95 * time.Second})
	if out := report(phoneB, event{key: "b-3", sender: "Luis Paz", amount: 10, at: 96 * time.Second}, event{key: "b-2", sender: "Luis Paz", amount: 10, at: 62 * time.Second}); out["b-2"] != "duplicate" || out["b-3"] != "duplicate" {
		t.Fatalf("copies of two payments: %v", out)
	}
	if originalOf("b-2") != "a-2" || originalOf("b-3") != "a-3" {
		t.Fatalf("pairing: b-2→%s b-3→%s", originalOf("b-2"), originalOf("b-3"))
	}
	// A third payment seen only by phone B is not merged: both originals
	// already have their copy from that phone.
	if out := report(phoneB, event{key: "b-4", sender: "Luis Paz", amount: 10, at: 100 * time.Second}); out["b-4"] != "registered" {
		t.Fatalf("third payment: %v", out)
	}
	// Two payments of the same amount and sender on one phone are never merged.
	if out := report(phoneA, event{key: "a-5", sender: "Ana Ruiz", amount: 15, at: 0}, event{key: "a-6", sender: "Ana Ruiz", amount: 15, at: 10 * time.Second}); out["a-5"] != "registered" || out["a-6"] != "registered" {
		t.Fatalf("same phone: %v", out)
	}
	// Outside the window, another sender or another amount is another payment.
	report(phoneA, event{key: "a-12", sender: "Mario Díaz", amount: 20, at: 0})
	if out := report(phoneB, event{key: "b-12w", sender: "Mario Díaz", amount: 20, at: 3 * time.Minute}, event{key: "b-12s", sender: "Mario D", amount: 20, at: 5 * time.Second}, event{key: "b-12m", sender: "Mario Díaz", amount: 20.5, at: 5 * time.Second}); out["b-12w"] != "registered" || out["b-12s"] != "registered" || out["b-12m"] != "registered" {
		t.Fatalf("distinct payments: %v", out)
	}
	if out := report(phoneB, event{key: "b-12", sender: "Mario Díaz", amount: 20, at: 5 * time.Second}); out["b-12"] != "duplicate" || originalOf("b-12") != "a-12" {
		t.Fatalf("copy within the window: %v", out)
	}

	// 3. The bank operation number decides when both copies carry it.
	report(phoneA, event{key: "a-10", sender: "Juan Soto", amount: 30, at: 0, operation: "00012345"})
	if out := report(phoneB, event{key: "b-10", sender: "Juan S.", amount: 30, at: 10 * time.Minute, operation: "00012345"}); out["b-10"] != "duplicate" || originalOf("b-10") != "a-10" {
		t.Fatalf("same operation: %v", out)
	}
	report(phoneA, event{key: "a-11", sender: "Eva Ríos", amount: 40, at: 0, operation: "00099999"})
	if out := report(phoneB, event{key: "b-11", sender: "Eva Ríos", amount: 40, at: 0, operation: "00088888"}); out["b-11"] != "registered" {
		t.Fatalf("different operations are different payments: %v", out)
	}

	// 4. Both phones report two equal payments at the same time: whatever the
	// order, two originals, each with exactly one copy.
	var wg sync.WaitGroup
	for i, token := range []string{phoneA, phoneB, phoneA, phoneB} {
		wg.Add(1)
		go func(i int, token string) {
			defer wg.Done()
			report(token, event{key: fmt.Sprintf("race-%s-%d", token[:1], i/2), sender: "Carla Vega", amount: 55, at: time.Duration(i) * time.Second})
		}(i, token)
	}
	wg.Wait()
	var originals, copies int
	if err := pool.QueryRow(ctx, `SELECT count(*) FILTER (WHERE duplicate_of IS NULL), count(*) FILTER (WHERE duplicate_of IS NOT NULL AND status='dismissed') FROM pay_notifications WHERE organization_id=$1 AND amount=55`, s.OrganizationID).Scan(&originals, &copies); err != nil {
		t.Fatal(err)
	}
	if originals != 2 || copies != 2 {
		t.Fatalf("concurrent reports: originals=%d copies=%d", originals, copies)
	}
	var unpaired int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM pay_notifications p WHERE p.organization_id=$1 AND p.amount=55 AND p.duplicate_of IS NULL
		AND NOT EXISTS (SELECT 1 FROM pay_notifications c WHERE c.duplicate_of=p.id)`, s.OrganizationID).Scan(&unpaired); err != nil || unpaired != 0 {
		t.Fatalf("each concurrent original has its copy: unpaired=%d err=%v", unpaired, err)
	}

	// Cash lists each real payment once and the bell announced each once,
	// inside the report transaction.
	list := httptest.NewRequest("GET", "/v1/admin/pay-notifications?page=1&size=100", nil)
	list = list.WithContext(context.WithValue(list.Context(), scopeKey{}, s))
	rec := httptest.NewRecorder()
	handler.Notifications(rec, list)
	var page struct {
		Items []struct{ ID, EventKey, Status string }
		Total int
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &page); err != nil || rec.Code != 200 {
		t.Fatalf("list: %d %s", rec.Code, rec.Body.String())
	}
	var stored, notices int
	if err := pool.QueryRow(ctx, `SELECT count(*) FILTER (WHERE duplicate_of IS NULL) FROM pay_notifications WHERE organization_id=$1`, s.OrganizationID).Scan(&stored); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM staff_notices WHERE organization_id=$1 AND kind='pay_detected'`, s.OrganizationID).Scan(&notices); err != nil {
		t.Fatal(err)
	}
	if page.Total != stored || len(page.Items) != stored || notices != stored {
		t.Fatalf("list total=%d items=%d originals=%d notices=%d", page.Total, len(page.Items), stored, notices)
	}
	ids := map[string]string{}
	for _, item := range page.Items {
		if item.EventKey == "com.bcp.innovacxion.yapeapp:b-1" {
			t.Fatal("the copy must not be listed")
		}
		ids[strings.TrimPrefix(item.EventKey, "com.bcp.innovacxion.yapeapp:")] = item.ID
	}

	// 5. Concurrent cashiers try the original and its copy on two sales: only
	// the original is associable, once.
	var registerID, copyID string
	if err := pool.QueryRow(ctx, `SELECT id FROM pay_notifications WHERE organization_id=$1 AND event_key=$2`, s.OrganizationID, "com.bcp.innovacxion.yapeapp:b-1").Scan(&copyID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO cash_registers(organization_id,location_id,name,created_by) VALUES($1,$2,'Dedupe cash',$3) RETURNING id`, s.OrganizationID, s.LocationID, s.UserID).Scan(&registerID); err != nil {
		t.Fatal(err)
	}
	shift := httptest.NewRequest("POST", "/test", strings.NewReader(fmt.Sprintf(`{"cashRegisterId":%q,"openingAmount":0}`, registerID)))
	shift = shift.WithContext(context.WithValue(ctx, scopeKey{}, s))
	rec = httptest.NewRecorder()
	api.openCashShift(rec, shift)
	if rec.Code != 201 {
		t.Fatalf("shift: %d %s", rec.Code, rec.Body.String())
	}
	orders := make([]string, 2)
	for i := range orders {
		if err := pool.QueryRow(ctx, `INSERT INTO orders(organization_id,location_id,channel,status,subtotal,total,created_by) VALUES($1,$2,'mostrador','listo',100,100,$3) RETURNING id`, s.OrganizationID, s.LocationID, s.UserID).Scan(&orders[i]); err != nil {
			t.Fatal(err)
		}
	}
	associate := func(noticeID, orderID string) int {
		r := httptest.NewRequest("POST", "/test", strings.NewReader(fmt.Sprintf(`{"orderId":%q,"method":"yape"}`, orderID)))
		r.SetPathValue("id", noticeID)
		r = r.WithContext(context.WithValue(ctx, scopeKey{}, s))
		w := httptest.NewRecorder()
		handler.AssociateNotification(w, r)
		return w.Code
	}
	results := make(chan int, 20)
	var associations sync.WaitGroup
	for i := range 20 {
		associations.Add(1)
		go func(i int) {
			defer associations.Done()
			target := ids["a-1"]
			if i%2 == 1 {
				target = copyID
			}
			results <- associate(target, orders[i%2])
		}(i)
	}
	associations.Wait()
	close(results)
	winners := 0
	for status := range results {
		switch status {
		case 200:
			winners++
		case 409:
		default:
			t.Fatalf("concurrent association status=%d", status)
		}
	}
	var payments, linked int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM payments WHERE organization_id=$1`, s.OrganizationID).Scan(&payments); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM pay_notifications WHERE organization_id=$1 AND payment_id IS NOT NULL`, s.OrganizationID).Scan(&linked); err != nil {
		t.Fatal(err)
	}
	if winners != 1 || payments != 1 || linked != 1 {
		t.Fatalf("one real charge: winners=%d payments=%d linked=%d", winners, payments, linked)
	}
	// A charge is linked to at most one notification, also in the database.
	if _, err := pool.Exec(ctx, `UPDATE pay_notifications SET payment_id=(SELECT payment_id FROM pay_notifications WHERE id=$2) WHERE id=$1`, ids["a-2"], ids["a-1"]); err == nil || !strings.Contains(err.Error(), "pay_notifications_payment_unique") {
		t.Fatalf("payment linked twice: %v", err)
	}
	// A copy cannot be made associable.
	if _, err := pool.Exec(ctx, `UPDATE pay_notifications SET status='detected' WHERE id=$1`, copyID); err == nil {
		t.Fatal("a copy must stay dismissed")
	}
}
