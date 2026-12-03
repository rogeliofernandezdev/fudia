package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	deliverypg "github.com/foods-platform/foods-backend/internal/modules/delivery/infrastructure/postgres"
	noticedomain "github.com/foods-platform/foods-backend/internal/modules/notifications/domain"
	noticepg "github.com/foods-platform/foods-backend/internal/modules/notifications/infrastructure/postgres"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/database"
	"github.com/foods-platform/foods-backend/internal/platform/maintenance"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
	"github.com/jackc/pgx/v5/pgxpool"
)

func seedOutboxOrder(t *testing.T, pool *pgxpool.Pool, s scope) string {
	t.Helper()
	var id string
	if err := pool.QueryRow(context.Background(), `INSERT INTO orders(organization_id,location_id,channel,status,subtotal,total) VALUES($1,$2,'mostrador','listo',10,10) RETURNING id`, s.OrganizationID, s.LocationID).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

func customerNoticeIDs(t *testing.T, pool *pgxpool.Pool, orderIDs []string) []string {
	t.Helper()
	rows, err := pool.Query(context.Background(), `SELECT id::text FROM customer_notices WHERE order_id=ANY($1::uuid[]) ORDER BY created_at,id`, orderIDs)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	ids := []string{}
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			t.Fatal(err)
		}
		ids = append(ids, id)
	}
	return ids
}

// Los avisos al cliente se escriben con la transacción del negocio: un rollback
// no deja aviso; tras el commit, aunque el proceso caiga antes de publicar
// nada, el barrido lo encuentra. Dos workers no se reparten el mismo aviso y
// una concesión vencida se recupera con un intento más.
func TestCustomerNoticeOutboxCommitRollbackConcurrencyAndLease(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	ctx := context.Background()
	notices := noticepg.New(pool)
	work := database.NewUnitOfWork(pool)
	notice := func(orderID string) noticedomain.CustomerInput {
		return noticedomain.CustomerInput{OrderID: orderID, Kind: "order_ready", CustomerPhone: "51999999999", ConversationID: "conv-" + orderID}
	}

	rolledBack := seedOutboxOrder(t, pool, s)
	tx, err := work.Begin(ctx, unitofwork.Options{})
	if err != nil {
		t.Fatal(err)
	}
	if err = notices.InsertCustomer(tx.Context(), s, notice(rolledBack)); err != nil {
		t.Fatal(err)
	}
	_ = tx.Rollback(ctx)
	if ids := customerNoticeIDs(t, pool, []string{rolledBack}); len(ids) != 0 {
		t.Fatalf("rollback left a notice: %v", ids)
	}

	orders := []string{}
	for range 12 {
		orderID := seedOutboxOrder(t, pool, s)
		tx, err := work.Begin(ctx, unitofwork.Options{})
		if err != nil {
			t.Fatal(err)
		}
		if err = notices.InsertCustomer(tx.Context(), s, notice(orderID)); err != nil {
			t.Fatal(err)
		}
		if err = tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
		// «Caída» después del commit: no se publica nada más.
		orders = append(orders, orderID)
	}
	want := map[string]bool{}
	for _, id := range customerNoticeIDs(t, pool, orders) {
		want[id] = true
	}
	if len(want) != len(orders) {
		t.Fatalf("committed notices missing: %d of %d", len(want), len(orders))
	}

	var mu sync.Mutex
	owners := map[string]int{}
	var wg sync.WaitGroup
	for range 2 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for range 6 {
				batch, err := notices.ClaimCustomer(ctx, 5)
				if err != nil {
					t.Error(err)
					return
				}
				mu.Lock()
				for _, item := range batch {
					if want[item.ID] {
						owners[item.ID]++
					}
				}
				mu.Unlock()
			}
		}()
	}
	wg.Wait()
	if len(owners) != len(want) {
		t.Fatalf("sweep recovered %d of %d committed notices", len(owners), len(want))
	}
	for id, count := range owners {
		if count != 1 {
			t.Fatalf("notice %s claimed %d times", id, count)
		}
	}

	// Concesión vencida (worker caído sin confirmar): se vuelve a reclamar.
	var first string
	for id := range want {
		first = id
		break
	}
	if _, err = pool.Exec(ctx, `UPDATE customer_notices SET claimed_until=now()-interval '1 second',next_attempt_at=now() WHERE id=$1`, first); err != nil {
		t.Fatal(err)
	}
	recovered := false
	for range 5 {
		batch, err := notices.ClaimCustomer(ctx, 50)
		if err != nil {
			t.Fatal(err)
		}
		for _, item := range batch {
			if item.ID == first {
				recovered = true
			}
		}
		if recovered || len(batch) == 0 {
			break
		}
	}
	var attempts int
	if err = pool.QueryRow(ctx, `SELECT attempts FROM customer_notices WHERE id=$1`, first).Scan(&attempts); err != nil {
		t.Fatal(err)
	}
	if !recovered || attempts != 2 {
		t.Fatalf("expired lease not recovered: %v attempts=%d", recovered, attempts)
	}
}

type deliveryOutboxFixture struct {
	partnerID string
	messages  []string
}

// seedDeliveryCancelledMessages crea mensajes de cancelación (siempre vigentes
// para la bandeja) con una central inactiva para no afectar otras cascadas.
func seedDeliveryCancelledMessages(t *testing.T, pool *pgxpool.Pool, s scope, count int) deliveryOutboxFixture {
	t.Helper()
	ctx := context.Background()
	nonce := time.Now().UnixNano()
	var fixture deliveryOutboxFixture
	if err := pool.QueryRow(ctx, `INSERT INTO delivery_partners(name,whatsapp_phone,active,priority) VALUES($1,$2,false,99) RETURNING id`,
		fmt.Sprintf("Central prueba %d", nonce), fmt.Sprintf("519%08d", nonce%100000000)).Scan(&fixture.partnerID); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM delivery_dispatches WHERE organization_id=$1`, s.OrganizationID)
		_, _ = pool.Exec(context.Background(), `DELETE FROM delivery_partners WHERE id=$1`, fixture.partnerID)
	})
	for range count {
		orderID := seedOutboxOrder(t, pool, s)
		var dispatchID, offerID, messageID string
		if err := pool.QueryRow(ctx, `INSERT INTO delivery_dispatches(organization_id,location_id,order_id,status) VALUES($1,$2,$3,'cancelled') RETURNING id`, s.OrganizationID, s.LocationID, orderID).Scan(&dispatchID); err != nil {
			t.Fatal(err)
		}
		if err := pool.QueryRow(ctx, `INSERT INTO delivery_dispatch_offers(organization_id,location_id,dispatch_id,partner_id,round,priority,status) VALUES($1,$2,$3,$4,1,1,'withdrawn') RETURNING id`, s.OrganizationID, s.LocationID, dispatchID, fixture.partnerID).Scan(&offerID); err != nil {
			t.Fatal(err)
		}
		if err := pool.QueryRow(ctx, `INSERT INTO delivery_partner_messages(organization_id,location_id,dispatch_id,offer_id,kind) VALUES($1,$2,$3,$4,'cancelled') RETURNING id`, s.OrganizationID, s.LocationID, dispatchID, offerID).Scan(&messageID); err != nil {
			t.Fatal(err)
		}
		fixture.messages = append(fixture.messages, messageID)
	}
	return fixture
}

func TestDeliveryOutboxConcurrentClaimsAndLeaseRecovery(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	ctx := context.Background()
	fixture := seedDeliveryCancelledMessages(t, pool, s, 10)
	want := map[string]bool{}
	for _, id := range fixture.messages {
		want[id] = true
	}
	repo := deliverypg.New(pool)
	var mu sync.Mutex
	owners := map[string]int{}
	var wg sync.WaitGroup
	for range 2 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for range 6 {
				batch, err := repo.ClaimMessages(ctx, 4)
				if err != nil {
					t.Error(err)
					return
				}
				mu.Lock()
				for _, message := range batch {
					if want[message.ID] {
						owners[message.ID]++
					}
				}
				mu.Unlock()
			}
		}()
	}
	wg.Wait()
	if len(owners) != len(want) {
		t.Fatalf("claimed %d of %d delivery messages", len(owners), len(want))
	}
	for id, count := range owners {
		if count != 1 {
			t.Fatalf("delivery message %s claimed %d times", id, count)
		}
	}
	first := fixture.messages[0]
	if _, err := pool.Exec(ctx, `UPDATE delivery_partner_messages SET claimed_until=now()-interval '1 second',next_attempt_at=now() WHERE id=$1`, first); err != nil {
		t.Fatal(err)
	}
	recovered := false
	for range 5 {
		batch, err := repo.ClaimMessages(ctx, 50)
		if err != nil {
			t.Fatal(err)
		}
		for _, message := range batch {
			recovered = recovered || message.ID == first
		}
		if recovered || len(batch) == 0 {
			break
		}
	}
	if !recovered {
		t.Fatal("expired delivery lease was not recovered")
	}
}

// El aviso al personal de un pedido o llamado de Concierge se escribe en la
// misma transacción: si el aviso falla, no queda pedido ni llamado.
func TestConciergeStaffNoticeCommitsWithTheEvent(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()
	nonce := time.Now().UnixNano()
	t.Setenv("FUDIA_CONCIERGE_API_KEY", "concierge-test-key")
	t.Setenv("FUDIA_CONCIERGE_LEGACY_AUTH", "true") // usa la clave estática; la firma se prueba en concierge_signature_integration_test.go
	if _, err := pool.Exec(ctx, `
		INSERT INTO organization_modules(organization_id,module_key,active) VALUES($1,'whatsapp_bot',true)
		ON CONFLICT(organization_id,module_key) DO UPDATE SET active=true,updated_at=now()`, s.OrganizationID); err != nil {
		t.Fatal(err)
	}
	var product string
	if err := pool.QueryRow(ctx, `
		INSERT INTO products(organization_id,sku,name,price,active,product_type,quantity_control,service_destination)
		VALUES($1,$2,'Chicha morada',6,true,'retail','none','direct') RETURNING id`, s.OrganizationID, fmt.Sprintf("OBX-%d", nonce)).Scan(&product); err != nil {
		t.Fatal(err)
	}
	createTable := func(body string) (string, string) {
		t.Helper()
		r := httptest.NewRequest("POST", "/v1/admin/tables", strings.NewReader(body))
		r = r.WithContext(context.WithValue(r.Context(), scopeKey{}, s))
		w := httptest.NewRecorder()
		api.createTable(w, r)
		var out struct{ ID, QrToken string }
		if w.Code != 201 || json.Unmarshal(w.Body.Bytes(), &out) != nil {
			t.Fatalf("create table: %d %s", w.Code, w.Body.String())
		}
		return out.ID, out.QrToken
	}
	_, counterToken := createTable(fmt.Sprintf(`{"name":"Mostrador OBX %d","serviceType":"counter"}`, nonce))
	tableID, tableToken := createTable(fmt.Sprintf(`{"name":"Mesa OBX %d","seats":2}`, nonce))
	concierge := func(token, path, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("POST", "/v1/integrations/concierge/"+token+path, strings.NewReader(body))
		req.Header.Set("X-Fudia-Concierge-Key", "concierge-test-key")
		rec := httptest.NewRecorder()
		api.Routes().ServeHTTP(rec, req)
		return rec
	}
	orderBody := func(conversation, requestID string) string {
		return fmt.Sprintf(`{"customerName":"Ana","customerPhone":"51922222222","conversationId":%q,"requestId":%q,"items":[{"productId":%q,"qty":1}]}`, conversation, requestID, product)
	}
	count := func(query string, args ...any) int {
		t.Helper()
		var n int
		if err := pool.QueryRow(ctx, query, args...).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}

	rec := concierge(counterToken, "/orders", orderBody("obx-ok", "obx-ok-1"))
	var created struct{ ID string }
	if rec.Code != 201 || json.Unmarshal(rec.Body.Bytes(), &created) != nil {
		t.Fatalf("counter order: %d %s", rec.Code, rec.Body.String())
	}
	if n := count(`SELECT count(*) FROM staff_notices WHERE organization_id=$1 AND order_id=$2 AND kind='counter_order'`, s.OrganizationID, created.ID); n != 1 {
		t.Fatalf("counter order notice: %d", n)
	}
	// Repetir el pedido no vuelve a avisar.
	if rec = concierge(counterToken, "/orders", orderBody("obx-ok", "obx-ok-1")); rec.Code != 200 {
		t.Fatalf("replay: %d %s", rec.Code, rec.Body.String())
	}
	if n := count(`SELECT count(*) FROM staff_notices WHERE organization_id=$1 AND order_id=$2`, s.OrganizationID, created.ID); n != 1 {
		t.Fatalf("replay duplicated notice: %d", n)
	}

	// Falla sintética del aviso, solo para esta empresa.
	trigger := fmt.Sprintf("test_fail_notice_%d", nonce)
	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		CREATE FUNCTION %[1]s() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF NEW.organization_id='%[2]s'::uuid THEN RAISE EXCEPTION 'synthetic notice failure'; END IF; RETURN NEW; END $$;
		CREATE TRIGGER %[1]s BEFORE INSERT ON staff_notices FOR EACH ROW EXECUTE FUNCTION %[1]s();`, trigger, s.OrganizationID)); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), fmt.Sprintf(`DROP TRIGGER IF EXISTS %[1]s ON staff_notices; DROP FUNCTION IF EXISTS %[1]s();`, trigger))
	})
	ordersBefore := count(`SELECT count(*) FROM orders WHERE organization_id=$1`, s.OrganizationID)
	if rec = concierge(counterToken, "/orders", orderBody("obx-fail", "obx-fail-1")); rec.Code < 500 {
		t.Fatalf("failing notice must fail the order: %d %s", rec.Code, rec.Body.String())
	}
	if rec = concierge(tableToken, "/orders", orderBody("obx-table", "obx-table-1")); rec.Code < 500 {
		t.Fatalf("failing notice must fail the table order: %d %s", rec.Code, rec.Body.String())
	}
	if n := count(`SELECT count(*) FROM orders WHERE organization_id=$1`, s.OrganizationID); n != ordersBefore {
		t.Fatalf("rolled back orders persisted: before=%d after=%d", ordersBefore, n)
	}
	if rec = concierge(tableToken, "/handoffs", `{"conversationId":"obx-help","reason":"Necesito ayuda"}`); rec.Code < 500 {
		t.Fatalf("failing notice must fail the handoff: %d %s", rec.Code, rec.Body.String())
	}
	if n := count(`SELECT count(*) FROM concierge_handoffs WHERE organization_id=$1 AND table_id=$2`, s.OrganizationID, tableID); n != 0 {
		t.Fatalf("rolled back handoff persisted: %d", n)
	}
	// Sin la falla, el llamado y su aviso quedan juntos.
	_, _ = pool.Exec(ctx, fmt.Sprintf(`DROP TRIGGER IF EXISTS %[1]s ON staff_notices`, trigger))
	if rec = concierge(tableToken, "/handoffs", `{"conversationId":"obx-help","reason":"Necesito ayuda"}`); rec.Code >= 300 {
		t.Fatalf("handoff: %d %s", rec.Code, rec.Body.String())
	}
	if n := count(`SELECT count(*) FROM staff_notices WHERE organization_id=$1 AND table_id=$2 AND kind='assistance_requested'`, s.OrganizationID, tableID); n != 1 {
		t.Fatalf("handoff notice: %d", n)
	}
}

// La retención solo borra filas terminales anteriores al plazo; nunca
// pendientes, en concesión ni resultados sin completar.
func TestRetentionDeletesOnlyEligibleRows(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	ctx := context.Background()
	nonce := time.Now().UnixNano()
	insertNotice := func(status, age string, attempts int, leased bool) string {
		t.Helper()
		orderID := seedOutboxOrder(t, pool, s)
		var id string
		if err := pool.QueryRow(ctx, `
			INSERT INTO customer_notices(organization_id,location_id,order_id,kind,customer_phone,conversation_id,status,attempts,created_at,dispatched_at,claimed_until)
			VALUES($1,$2,$3,'order_ready','51999999999','c',$4,$5,now()-$6::interval,CASE WHEN $4='dispatched' THEN now()-$6::interval END,CASE WHEN $7 THEN now()+interval '1 minute' END)
			RETURNING id`, s.OrganizationID, s.LocationID, orderID, status, attempts, age, leased).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	oldDispatched := insertNotice("dispatched", "100 days", 1, false)
	newDispatched := insertNotice("dispatched", "1 day", 1, false)
	oldDead := insertNotice("pending", "100 days", 5, false)
	oldLeased := insertNotice("pending", "100 days", 5, true)
	freshPending := insertNotice("pending", "1 minute", 0, false)

	delivery := seedDeliveryCancelledMessages(t, pool, s, 2)
	if _, err := pool.Exec(ctx, `UPDATE delivery_partner_messages SET status='dispatched',dispatched_at=now()-interval '100 days',created_at=now()-interval '100 days' WHERE id=$1`, delivery.messages[0]); err != nil {
		t.Fatal(err)
	}

	recipient := fmt.Sprintf("retention-%d@fudia.app", nonce)
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM mailing_messages WHERE recipient=$1`, recipient)
	})
	insertMail := func(status, age string) string {
		t.Helper()
		var id string
		if err := pool.QueryRow(ctx, `INSERT INTO mailing_messages(type,recipient,subject,body,status,created_at,delivered_at)
			VALUES('ops_alert',$1,'s','b',$2,now()-$3::interval,CASE WHEN $2='delivered' THEN now()-$3::interval END) RETURNING id`, recipient, status, age).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	oldDelivered, oldDeadMail, oldPendingMail, newDelivered := insertMail("delivered", "100 days"), insertMail("dead", "100 days"), insertMail("pending", "100 days"), insertMail("delivered", "1 day")

	operationSequence := 0
	insertOperation := func(completedAge string) string {
		t.Helper()
		var id string
		// Scope is unique to this fixture; a sequence avoids clock collisions on Windows.
		operationSequence++
		key := fmt.Sprintf("%064d", operationSequence)
		if err := pool.QueryRow(ctx, `INSERT INTO operation_requests(organization_id,location_id,user_id,operation,key_hash,request_hash,result,created_at,completed_at)
			VALUES($1,$2,$3,'test.retention',$4,$4,CASE WHEN $5<>'' THEN '{}'::jsonb END,now()-interval '400 days',CASE WHEN $5<>'' THEN now()-$5::interval END) RETURNING id`,
			s.OrganizationID, s.LocationID, s.UserID, key, completedAge).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	oldOperation, newOperation, openOperation := insertOperation("200 days"), insertOperation("1 day"), insertOperation("")
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM operation_requests WHERE organization_id=$1`, s.OrganizationID)
	})

	retention := maintenance.NewRetention(pool, maintenance.RetentionPolicy{Notices: 90 * 24 * time.Hour, Mail: 90 * 24 * time.Hour, Operations: 180 * 24 * time.Hour, BatchSize: 1, MaxBatches: 50})
	report, err := retention.Run(ctx)
	if err != nil {
		t.Fatal(err)
	}
	exists := func(table, id string) bool {
		var found bool
		if err := pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM `+table+` WHERE id=$1)`, id).Scan(&found); err != nil {
			t.Fatal(err)
		}
		return found
	}
	for _, id := range []string{oldDispatched, oldDead} {
		if exists("customer_notices", id) {
			t.Fatalf("eligible customer notice kept: %s", id)
		}
	}
	for _, id := range []string{newDispatched, oldLeased, freshPending} {
		if !exists("customer_notices", id) {
			t.Fatalf("customer notice deleted too early: %s", id)
		}
	}
	if exists("delivery_partner_messages", delivery.messages[0]) || !exists("delivery_partner_messages", delivery.messages[1]) {
		t.Fatal("delivery retention mismatch")
	}
	if exists("mailing_messages", oldDelivered) || exists("mailing_messages", oldDeadMail) || !exists("mailing_messages", oldPendingMail) || !exists("mailing_messages", newDelivered) {
		t.Fatal("mailing retention mismatch")
	}
	if exists("operation_requests", oldOperation) || !exists("operation_requests", newOperation) || !exists("operation_requests", openOperation) {
		t.Fatal("operation retention mismatch")
	}
	if report["customer_notices_dispatched"] < 1 || report["operation_requests"] < 1 {
		t.Fatalf("report=%v", report)
	}
	// 0 desactiva y el diario idempotente nunca baja del piso de seguridad.
	disabled := maintenance.NewRetention(pool, maintenance.RetentionPolicy{Operations: time.Minute})
	if disabled.Policy().Operations != maintenance.MinOperationRetention || disabled.Policy().Notices != 0 {
		t.Fatalf("policy floors: %+v", disabled.Policy())
	}
	if got := maintenance.RetentionFromEnv(func(key string) string {
		return map[string]string{"FUDIA_RETENTION_MAIL_DAYS": "0", "FUDIA_RETENTION_NOTICE_DAYS": "x"}[key]
	}); got.Mail != 0 || got.Notices != 90*24*time.Hour || got.Operations != 180*24*time.Hour {
		t.Fatalf("env policy: %+v", got)
	}
}

// El reencolado manual: vista previa por defecto sin cambios, ejecución con
// operador y fila de auditoría, sin comprobantes ni datos personales.
func TestRequeueDryRunAndAudit(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	ctx := context.Background()
	repairs := maintenance.NewRepairs(pool)
	orderID := seedOutboxOrder(t, pool, s)
	var noticeID string
	if err := pool.QueryRow(ctx, `INSERT INTO customer_notices(organization_id,location_id,order_id,kind,customer_phone,conversation_id,attempts)
		VALUES($1,$2,$3,'order_ready','51999999999','c',5) RETURNING id`, s.OrganizationID, s.LocationID, orderID).Scan(&noticeID); err != nil {
		t.Fatal(err)
	}
	delivery := seedDeliveryCancelledMessages(t, pool, s, 1)
	if _, err := pool.Exec(ctx, `UPDATE delivery_partner_messages SET attempts=5 WHERE id=$1`, delivery.messages[0]); err != nil {
		t.Fatal(err)
	}
	recipient := fmt.Sprintf("requeue-%d@fudia.app", time.Now().UnixNano())
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM mailing_messages WHERE recipient=$1`, recipient)
		_, _ = pool.Exec(context.Background(), `DELETE FROM operation_repairs WHERE operator='oncall-test'`)
	})
	var mailID string
	if err := pool.QueryRow(ctx, `INSERT INTO mailing_messages(type,recipient,subject,body,status,attempts) VALUES('ops_alert',$1,'s','b','dead',5) RETURNING id`, recipient).Scan(&mailID); err != nil {
		t.Fatal(err)
	}
	audits := func() int {
		var n int
		if err := pool.QueryRow(ctx, `SELECT count(*) FROM operation_repairs WHERE operator='oncall-test'`).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}

	preview, err := repairs.Requeue(ctx, maintenance.RequeueRequest{Kind: maintenance.KindCustomerNotice, IDs: []string{noticeID}})
	if err != nil || !preview.DryRun || len(preview.Items) != 1 || preview.Items[0].PreviousAttempts != 5 || preview.Requeued != 0 || preview.RepairID != "" {
		t.Fatalf("preview: %+v %v", preview, err)
	}
	var attempts int
	if err = pool.QueryRow(ctx, `SELECT attempts FROM customer_notices WHERE id=$1`, noticeID).Scan(&attempts); err != nil || attempts != 5 || audits() != 0 {
		t.Fatalf("dry run changed data: attempts=%d audits=%d %v", attempts, audits(), err)
	}
	no := false
	var failure *apperror.Error
	for _, bad := range []maintenance.RequeueRequest{
		{Kind: maintenance.KindCustomerNotice, DryRun: &no},
		{Kind: maintenance.KindCustomerNotice, DryRun: &no, Operator: "ana@fudia.app"},
		{Kind: "fiscal_document", DryRun: &no, Operator: "oncall-test"},
		{Kind: maintenance.KindCustomerNotice, Limit: 51},
		{Kind: maintenance.KindCustomerNotice, IDs: []string{"PED-1"}},
	} {
		if _, err = repairs.Requeue(ctx, bad); !errors.As(err, &failure) || failure.Kind != apperror.Invalid {
			t.Fatalf("invalid request accepted: %+v %v", bad, err)
		}
	}
	for _, kind := range []struct{ kind, id, table string }{
		{maintenance.KindCustomerNotice, noticeID, "customer_notices"},
		{maintenance.KindDeliveryMessage, delivery.messages[0], "delivery_partner_messages"},
		{maintenance.KindMailing, mailID, "mailing_messages"},
	} {
		out, err := repairs.Requeue(ctx, maintenance.RequeueRequest{Kind: kind.kind, IDs: []string{kind.id}, DryRun: &no, Operator: "OnCall-Test", Ticket: "INC-42"})
		if err != nil || out.DryRun || out.Requeued != 1 || out.RepairID == "" {
			t.Fatalf("%s requeue: %+v %v", kind.kind, out, err)
		}
		var status string
		if err = pool.QueryRow(ctx, `SELECT status,attempts FROM `+kind.table+` WHERE id=$1`, kind.id).Scan(&status, &attempts); err != nil || status != "pending" || attempts != 0 {
			t.Fatalf("%s not requeued: %s %d %v", kind.kind, status, attempts, err)
		}
		var items, operator, ticket string
		if err = pool.QueryRow(ctx, `SELECT items::text,operator,ticket FROM operation_repairs WHERE id=$1`, out.RepairID).Scan(&items, &operator, &ticket); err != nil ||
			!strings.Contains(items, kind.id) || !strings.Contains(items, `"previousAttempts": 5`) || operator != "oncall-test" || ticket != "INC-42" {
			t.Fatalf("%s audit: %s %s %s %v", kind.kind, items, operator, ticket, err)
		}
	}
	// Ya reencolados: un segundo intento no encuentra nada y no audita.
	before := audits()
	if out, err := repairs.Requeue(ctx, maintenance.RequeueRequest{Kind: maintenance.KindMailing, IDs: []string{mailID}, DryRun: &no, Operator: "oncall-test"}); err != nil || out.Requeued != 0 || audits() != before {
		t.Fatalf("empty requeue audited: %+v %v", out, err)
	}
}
