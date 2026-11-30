package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	auditpg "github.com/foods-platform/foods-backend/internal/modules/audit/infrastructure/postgres"
	deliveryapp "github.com/foods-platform/foods-backend/internal/modules/delivery/application"
	deliverypg "github.com/foods-platform/foods-backend/internal/modules/delivery/infrastructure/postgres"
	inventoryapp "github.com/foods-platform/foods-backend/internal/modules/inventory/application"
	inventorycontracts "github.com/foods-platform/foods-backend/internal/modules/inventory/contracts"
	inventorypg "github.com/foods-platform/foods-backend/internal/modules/inventory/infrastructure/postgres"
	noticeapp "github.com/foods-platform/foods-backend/internal/modules/notifications/application"
	noticecontracts "github.com/foods-platform/foods-backend/internal/modules/notifications/contracts"
	noticepg "github.com/foods-platform/foods-backend/internal/modules/notifications/infrastructure/postgres"
	serviceapp "github.com/foods-platform/foods-backend/internal/modules/service/application"
	servicedomain "github.com/foods-platform/foods-backend/internal/modules/service/domain"
	servicepg "github.com/foods-platform/foods-backend/internal/modules/service/infrastructure/postgres"
	"github.com/foods-platform/foods-backend/internal/platform/database"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// failingNotices guarda el aviso con el contexto recibido y luego falla: si el
// aviso viaja en la transacción del caso de uso, el rollback lo borra.
type failingNotices struct{ inner noticecontracts.Publisher }

func (f failingNotices) Publish(ctx context.Context, s requestscope.Scope, n noticecontracts.Notice) error {
	if err := f.inner.Publish(ctx, s, n); err != nil {
		return err
	}
	return errors.New("forced notice failure")
}

func (f failingNotices) PublishCustomer(ctx context.Context, s requestscope.Scope, n noticecontracts.CustomerNotice) error {
	return f.inner.PublishCustomer(ctx, s, n)
}

func hardeningCall(handler func(http.ResponseWriter, *http.Request), method, body, id string, subject scope) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, "/", bytes.NewReader([]byte(body)))
	if id != "" {
		req.SetPathValue("id", id)
	}
	req = req.WithContext(context.WithValue(req.Context(), scopeKey{}, subject))
	rec := httptest.NewRecorder()
	handler(rec, req)
	return rec
}

// hardeningDeliveryOrder crea un pedido de delivery y lo pasa a preparación.
func hardeningDeliveryOrder(t *testing.T, api *integrationAPI, pool *pgxpool.Pool, s scope) string {
	t.Helper()
	var productID string
	if err := pool.QueryRow(context.Background(), `INSERT INTO products(organization_id,sku,name,price,active,product_type,quantity_control) VALUES($1,$2,'Lomo saltado',30,true,'prepared','none') RETURNING id`, s.OrganizationID, fmt.Sprintf("HARD-%d", time.Now().UnixNano())).Scan(&productID); err != nil {
		t.Fatal(err)
	}
	body := fmt.Sprintf(`{"channel":"delivery","customerName":"Ana","customerPhone":"999123456","address":"Av. Perú 100","reference":"Puerta azul","deliveryFee":5,"sendToKitchen":true,"items":[{"productId":%q,"qty":2}]}`, productID)
	rec := hardeningCall(api.createOrder, "POST", body, "", s)
	if rec.Code != 201 {
		t.Fatalf("create delivery: %d %s", rec.Code, rec.Body.String())
	}
	var out struct{ ID string }
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	if rec := hardeningCall(api.updateKitchenTicketStatus, "PATCH", `{"status":"preparando"}`, out.ID, s); rec.Code != 204 {
		t.Fatalf("kitchen: %d %s", rec.Code, rec.Body.String())
	}
	return out.ID
}

// La base acepta una sola central por despacho aunque las aceptaciones se
// salten el bloqueo de la aplicación (LockOfferByToken): el UPDATE condicional
// deja un ganador y las demás reciben ErrOfferTaken sin abortar la base.
func TestDeliveryAcceptanceGuardHasOneWinnerWithoutApplicationLock(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()
	prefix := fmt.Sprintf("518%08d", time.Now().UnixNano()%100000000)
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM organization_delivery_settings WHERE organization_id=$1`, s.OrganizationID)
		_, _ = pool.Exec(context.Background(), `DELETE FROM delivery_dispatches WHERE organization_id=$1`, s.OrganizationID)
		_, _ = pool.Exec(context.Background(), `DELETE FROM delivery_partners WHERE whatsapp_phone LIKE $1`, prefix+"%")
	})
	const partners = 5
	for i := range partners {
		rec := hardeningCall(api.handlers.Delivery.CreatePartner, "POST", fmt.Sprintf(`{"name":"Central %d","whatsappPhone":"+%s%d"}`, i, prefix, i), "", s)
		if rec.Code != 201 {
			t.Fatalf("create partner: %d %s", rec.Code, rec.Body.String())
		}
	}
	if rec := hardeningCall(api.handlers.Delivery.SetOrganizationDelivery, "PUT", `{"enabled":true}`, s.OrganizationID, s); rec.Code != 200 {
		t.Fatalf("enable delivery: %d %s", rec.Code, rec.Body.String())
	}
	orderID := hardeningDeliveryOrder(t, api, pool, s)
	var dispatchID string
	if err := pool.QueryRow(ctx, `SELECT id FROM delivery_dispatches WHERE order_id=$1 AND status='searching'`, orderID).Scan(&dispatchID); err != nil {
		t.Fatalf("dispatch searching: %v", err)
	}
	rows, err := pool.Query(ctx, `SELECT f.id::text FROM delivery_dispatch_offers f JOIN delivery_partners p ON p.id=f.partner_id
		WHERE f.dispatch_id=$1 AND f.status='pending' AND p.whatsapp_phone LIKE $2`, dispatchID, prefix+"%")
	if err != nil {
		t.Fatal(err)
	}
	var offers []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			t.Fatal(err)
		}
		offers = append(offers, id)
	}
	rows.Close()
	if len(offers) != partners {
		t.Fatalf("expected %d pending offers, got %d", partners, len(offers))
	}

	repo := deliverypg.New(pool)
	work := database.NewUnitOfWork(pool)
	dispatchScope := requestscope.Scope{OrganizationID: s.OrganizationID, LocationID: s.LocationID}
	start := make(chan struct{})
	results := make(chan error, len(offers))
	for _, offerID := range offers {
		go func(offerID string) {
			<-start
			tx, err := work.Begin(ctx, unitofwork.Options{})
			if err != nil {
				results <- err
				return
			}
			defer tx.Rollback(ctx)
			if err = repo.Accept(tx.Context(), dispatchScope, dispatchID, offerID); err != nil {
				results <- err
				return
			}
			results <- tx.Commit(ctx)
		}(offerID)
	}
	close(start)
	won, taken := 0, 0
	for range offers {
		switch err := <-results; {
		case err == nil:
			won++
		case errors.Is(err, deliveryapp.ErrOfferTaken):
			taken++
		default:
			t.Fatalf("unexpected acceptance error: %v", err)
		}
	}
	if won != 1 || taken != partners-1 {
		t.Fatalf("exactly one winner expected: won=%d taken=%d", won, taken)
	}
	var accepted, pending int
	var status string
	var assigned bool
	if err := pool.QueryRow(ctx, `
		SELECT count(*) FILTER (WHERE f.status='accepted'),count(*) FILTER (WHERE f.status='pending'),d.status,
		       bool_or(f.status='accepted' AND f.partner_id=d.accepted_partner_id)
		FROM delivery_dispatches d JOIN delivery_dispatch_offers f ON f.dispatch_id=d.id
		WHERE d.id=$1 GROUP BY d.status`, dispatchID).Scan(&accepted, &pending, &status, &assigned); err != nil {
		t.Fatal(err)
	}
	if accepted != 1 || pending != 0 || status != "accepted" || !assigned {
		t.Fatalf("dispatch inconsistent: accepted=%d pending=%d status=%s assigned=%v", accepted, pending, status, assigned)
	}
	// Respaldo final: una segunda oferta aceptada del mismo despacho viola el índice.
	_, err = pool.Exec(ctx, `UPDATE delivery_dispatch_offers SET status='accepted' WHERE dispatch_id=$1 AND status='withdrawn' AND id=$2`, dispatchID, offers[0])
	var pgErr *pgconn.PgError
	if err == nil {
		// offers[0] fue la ganadora: probar con otra.
		_, err = pool.Exec(ctx, `UPDATE delivery_dispatch_offers SET status='accepted' WHERE dispatch_id=$1 AND status='withdrawn' AND id=$2`, dispatchID, offers[1])
	}
	if !errors.As(err, &pgErr) || pgErr.Code != "23505" {
		t.Fatalf("second accepted offer must violate the unique index: %v", err)
	}
}

// El aviso «ninguna central aceptó» se guarda en la transacción del despacho:
// si algo falla después de guardarlo, el rollback no deja ni despacho ni aviso.
func TestDeliveryUnassignedNoticeRollsBackWithDispatch(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM organization_delivery_settings WHERE organization_id=$1`, s.OrganizationID)
		_, _ = pool.Exec(context.Background(), `DELETE FROM delivery_dispatches WHERE organization_id=$1`, s.OrganizationID)
	})
	// Delivery Fudia todavía apagado: el pedido llega a preparación sin despacho.
	orderID := hardeningDeliveryOrder(t, api, pool, s)
	// Activarlo en un país sin centrales: el despacho queda sin asignar y avisa a caja.
	if _, err := pool.Exec(ctx, `INSERT INTO organization_delivery_settings(organization_id,enabled) VALUES($1,true)`, s.OrganizationID); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE organization_fiscal_profiles SET country_code='CL' WHERE organization_id=$1`, s.OrganizationID); err != nil {
		t.Fatal(err)
	}
	notices := noticeapp.New(noticepg.New(pool), nil)
	counts := func() (dispatches, unassigned int) {
		t.Helper()
		if err := pool.QueryRow(ctx, `SELECT (SELECT count(*) FROM delivery_dispatches WHERE order_id=$1),
			(SELECT count(*) FROM staff_notices WHERE organization_id=$2 AND kind='delivery_unassigned')`, orderID, s.OrganizationID).Scan(&dispatches, &unassigned); err != nil {
			t.Fatal(err)
		}
		return
	}
	failing := deliveryapp.NewDispatcher(deliverypg.New(pool), database.NewUnitOfWork(pool)).WithNotices(failingNotices{notices})
	failing.OrderChanged(ctx, requestscope.Scope{OrganizationID: s.OrganizationID, LocationID: s.LocationID}, orderID)
	if dispatches, unassigned := counts(); dispatches != 0 || unassigned != 0 {
		t.Fatalf("rollback must leave neither dispatch nor notice: dispatches=%d notices=%d", dispatches, unassigned)
	}
	working := deliveryapp.NewDispatcher(deliverypg.New(pool), database.NewUnitOfWork(pool)).WithNotices(notices)
	working.OrderChanged(ctx, requestscope.Scope{OrganizationID: s.OrganizationID, LocationID: s.LocationID}, orderID)
	if dispatches, unassigned := counts(); dispatches != 1 || unassigned != 1 {
		t.Fatalf("commit must keep dispatch and notice together: dispatches=%d notices=%d", dispatches, unassigned)
	}
}

// El aviso de «No asistió» se confirma con el vencimiento: si falla, la
// reserva sigue abierta y no queda aviso.
func TestReservationNoShowNoticeRollsBackWithExpiry(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	ctx := context.Background()
	var id string
	if err := pool.QueryRow(ctx, `
		INSERT INTO reservations(organization_id,location_id,customer_name,starts_at,guests,status,tolerance_minutes)
		VALUES($1,$2,'Rollback Aviso',now()-interval '30 minutes',2,'pending',10) RETURNING id`, s.OrganizationID, s.LocationID).Scan(&id); err != nil {
		t.Fatal(err)
	}
	notices := noticeapp.New(noticepg.New(pool), nil)
	reservations := serviceapp.NewReservations(servicepg.NewReservations(pool), database.NewUnitOfWork(pool), auditpg.New(pool)).
		WithNotices(failingNotices{notices})
	if _, err := reservations.ExpireOverdue(ctx); err == nil {
		t.Fatal("a failed notice must fail the sweep")
	}
	var status string
	var count int
	if err := pool.QueryRow(ctx, `SELECT r.status,(SELECT count(*) FROM staff_notices n WHERE n.organization_id=r.organization_id AND n.kind='reservation_no_show')
		FROM reservations r WHERE r.id=$1`, id).Scan(&status, &count); err != nil {
		t.Fatal(err)
	}
	if status != "pending" || count != 0 {
		t.Fatalf("rollback must keep the reservation open without notice: %s %d", status, count)
	}
	if _, err := serviceapp.NewReservations(servicepg.NewReservations(pool), database.NewUnitOfWork(pool), auditpg.New(pool)).WithNotices(notices).ExpireOverdue(ctx); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `SELECT r.status,(SELECT count(*) FROM staff_notices n WHERE n.organization_id=r.organization_id AND n.kind='reservation_no_show')
		FROM reservations r WHERE r.id=$1`, id).Scan(&status, &count); err != nil {
		t.Fatal(err)
	}
	if status != "no_show" || count != 1 {
		t.Fatalf("commit must expire with one notice: %s %d", status, count)
	}
}

// La exclusión reservations_table_no_overlap repite Overlaps: dos altas
// simultáneas que se saltan la validación terminan en una reserva y un
// conflicto; horarios contiguos y reservas canceladas no bloquean.
func TestReservationOverlapExclusionHasOneWinner(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()
	var tableID string
	if err := pool.QueryRow(ctx, `INSERT INTO tables(organization_id,location_id,name,seats,zone,qr_token)
		VALUES($1,$2,'Mesa exclusión',4,'Principal',md5($3)) RETURNING id`, s.OrganizationID, s.LocationID, fmt.Sprint(time.Now().UnixNano())).Scan(&tableID); err != nil {
		t.Fatal(err)
	}
	base := time.Now().UTC().Add(48 * time.Hour).Truncate(time.Hour)
	zero, deposit := 0, "0"
	input := func(starts time.Time) servicedomain.ReservationInput {
		return servicedomain.ReservationInput{CustomerName: "Carrera", StartsAt: starts.Format(time.RFC3339), Guests: 2, DurationMinutes: 90,
			ToleranceMinutes: &zero, DepositAmount: &deposit, TableID: &tableID}
	}
	repo := servicepg.NewReservations(pool)
	work := database.NewUnitOfWork(pool)
	// Sin bloqueo de mesa ni Overlaps: solo la base decide. Dos inserciones
	// exactamente simultáneas de rangos que se cruzan pueden terminar en un
	// interbloqueo (40P01): PostgreSQL aborta una transacción y la otra sigue
	// con el resultado real, así que el intento abortado se repite una vez y
	// observa el conflicto (o el hueco) definitivo.
	start := make(chan struct{})
	results := make(chan error, 2)
	createOnce := func(ctx context.Context, starts time.Time) error {
		tx, err := work.Begin(ctx, unitofwork.Options{})
		if err != nil {
			return err
		}
		defer tx.Rollback(ctx)
		if _, err = repo.Create(tx.Context(), s, input(starts), starts); err != nil {
			return err
		}
		return tx.Commit(ctx)
	}
	isDeadlock := func(err error) bool {
		var pgErr *pgconn.PgError
		return errors.As(err, &pgErr) && pgErr.Code == "40P01"
	}
	for _, offset := range []time.Duration{0, 30 * time.Minute} {
		go func(starts time.Time) {
			<-start
			err := createOnce(ctx, starts)
			if isDeadlock(err) {
				err = createOnce(ctx, starts)
			}
			results <- err
		}(base.Add(offset))
	}
	close(start)
	created, conflicts := 0, 0
	for range 2 {
		switch err := <-results; {
		case err == nil:
			created++
		case errors.Is(err, serviceapp.ErrConflict):
			conflicts++
		default:
			t.Fatalf("unexpected reservation error: %v", err)
		}
	}
	if created != 1 || conflicts != 1 {
		t.Fatalf("one reservation and one conflict expected: created=%d conflicts=%d", created, conflicts)
	}
	// Por HTTP: dos altas simultáneas que se cruzan dejan una sola reserva; la
	// otra recibe 409 reservation_conflict (por la validación o por la base).
	httpStart := base.Add(6 * time.Hour)
	bodies := make(chan *httptest.ResponseRecorder, 2)
	var wg sync.WaitGroup
	gate := make(chan struct{})
	for _, offset := range []time.Duration{0, 45 * time.Minute} {
		wg.Add(1)
		go func(starts time.Time) {
			defer wg.Done()
			<-gate
			bodies <- hardeningCall(api.createReservation, "POST", fmt.Sprintf(`{"customerName":"Simultánea","startsAt":%q,"guests":2,"durationMinutes":90,"tableId":%q,"depositAmount":"0"}`, starts.Format(time.RFC3339), tableID), "", s)
		}(httpStart.Add(offset))
	}
	close(gate)
	wg.Wait()
	close(bodies)
	ok, rejected := 0, 0
	for rec := range bodies {
		switch {
		case rec.Code == 201:
			ok++
		case rec.Code == 409 && strings.Contains(rec.Body.String(), "reservation_conflict"):
			rejected++
		default:
			t.Fatalf("unexpected reservation response: %d %s", rec.Code, rec.Body.String())
		}
	}
	if ok != 1 || rejected != 1 {
		t.Fatalf("one HTTP winner expected: ok=%d rejected=%d", ok, rejected)
	}
	// Contigua (fin = inicio) y una reserva cancelada no bloquean.
	first := base.Add(12 * time.Hour)
	adjacent := first.Add(90 * time.Minute)
	for _, starts := range []time.Time{first, adjacent} {
		func() {
			tx, err := work.Begin(ctx, unitofwork.Options{})
			if err != nil {
				t.Fatal(err)
			}
			defer tx.Rollback(ctx)
			if _, err = repo.Create(tx.Context(), s, input(starts), starts); err != nil {
				t.Fatalf("adjacent slot must be allowed: %v", err)
			}
			if err = tx.Commit(ctx); err != nil {
				t.Fatal(err)
			}
		}()
	}
	if _, err := pool.Exec(ctx, `UPDATE reservations SET status='cancelled' WHERE organization_id=$1 AND table_id=$2 AND starts_at=$3`, s.OrganizationID, tableID, adjacent); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO reservations(organization_id,location_id,customer_name,starts_at,guests,duration_minutes,table_id,tolerance_minutes)
		VALUES($1,$2,'Tras cancelar',$3,2,60,$4,0)`, s.OrganizationID, s.LocationID, adjacent.Add(10*time.Minute), tableID); err != nil {
		t.Fatalf("a cancelled reservation must not block: %v", err)
	}
}

// Kárdex: el mismo evento de origen aplicado dos veces deja un movimiento; las
// secuencias legítimas (otra ronda, reversa, reconsumo tras editar, recepción
// por líneas y devolución) siguen y el saldo coincide con la suma del Kárdex.
func TestStockMovementSourceIdentityKeepsOneMovementPerEvent(t *testing.T) {
	pool := integrationPool(t)
	s := scopeForInventory{seedInventoryScope(t, pool), pool}
	ctx := context.Background()
	itemID := inventoryValuationItem(t, s, "Gaseosa identidad", 10, 2)
	var productID, orderID string
	if err := pool.QueryRow(ctx, `INSERT INTO products(organization_id,sku,name,price,active,product_type,quantity_control) VALUES($1,$2,'Gaseosa identidad',5,true,'retail','inventory') RETURNING id`,
		s.OrganizationID, fmt.Sprintf("KID-%d", time.Now().UnixNano())).Scan(&productID); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE inventory_items SET product_id=$2 WHERE id=$1`, itemID, productID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO orders(organization_id,location_id,channel,status) VALUES($1,$2,'mostrador','nuevo') RETURNING id`, s.OrganizationID, s.LocationID).Scan(&orderID); err != nil {
		t.Fatal(err)
	}
	stock := inventoryapp.NewStock(inventorypg.NewStock(pool), database.NewUnitOfWork(pool), auditpg.New(pool))
	work := database.NewUnitOfWork(pool)
	inTx := func(apply func(context.Context) error) {
		t.Helper()
		tx, err := work.Begin(ctx, unitofwork.Options{})
		if err != nil {
			t.Fatal(err)
		}
		defer tx.Rollback(ctx)
		if err = apply(tx.Context()); err != nil {
			t.Fatal(err)
		}
		if err = tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
	}
	state := func() (balance float64, movements map[string]int, sum float64) {
		t.Helper()
		if err := pool.QueryRow(ctx, `SELECT quantity::float8 FROM stock_balances WHERE organization_id=$1 AND location_id=$2 AND inventory_item_id=$3`, s.OrganizationID, s.LocationID, itemID).Scan(&balance); err != nil {
			t.Fatal(err)
		}
		rows, err := pool.Query(ctx, `SELECT movement_type,count(*),sum(quantity_delta)::float8 FROM stock_movements WHERE organization_id=$1 AND inventory_item_id=$2 GROUP BY movement_type`, s.OrganizationID, itemID)
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		movements = map[string]int{}
		for rows.Next() {
			var kind string
			var count int
			var delta float64
			if err := rows.Scan(&kind, &count, &delta); err != nil {
				t.Fatal(err)
			}
			movements[kind], sum = count, sum+delta
		}
		return
	}
	order := func(qty float64, kind string) func(context.Context) error {
		return func(tx context.Context) error {
			return stock.ApplyOrderQuantityDelta(tx, s.scope, orderID, map[string]float64{productID: qty}, kind)
		}
	}
	// Mismo evento dos veces en su transacción: un movimiento, una salida.
	inTx(func(tx context.Context) error {
		if err := order(2, "sale")(tx); err != nil {
			return err
		}
		return order(2, "sale")(tx)
	})
	if balance, movements, _ := state(); balance != 8 || movements["sale"] != 1 {
		t.Fatalf("double apply must count once: balance=%v movements=%v", balance, movements)
	}
	inTx(order(1, "sale"))             // otra ronda
	inTx(order(-3, "sale_reversal"))   // cancelación
	inTx(order(1, "sale_adjustment"))  // reconsumo tras editar
	inTx(order(-1, "sale_adjustment")) // otra edición
	balance, movements, sum := state()
	if balance != 10 || movements["sale"] != 2 || movements["sale_reversal"] != 1 || movements["sale_adjustment"] != 2 || sum != 0 {
		t.Fatalf("legitimate order sequence: balance=%v movements=%v sum=%v", balance, movements, sum)
	}

	// Recepción por líneas: la misma línea dos veces es una repetición; otra línea
	// del mismo documento y la devolución posterior se aplican.
	var receiptID, returnID string
	if err := pool.QueryRow(ctx, `SELECT gen_random_uuid()::text,gen_random_uuid()::text`).Scan(&receiptID, &returnID); err != nil {
		t.Fatal(err)
	}
	ledger := inventoryapp.NewPurchaseLedger(inventorypg.NewStock(pool))
	line := inventorycontracts.PurchaseReceipt{ItemID: itemID, ProductID: &productID, Quantity: 4, UnitsPerPresentation: 1, UnitCost: 2, ReceiptID: receiptID, LineID: "11111111-1111-1111-1111-111111111111"}
	inTx(func(tx context.Context) error {
		if err := ledger.ReceivePurchase(tx, s.scope, line); err != nil {
			return err
		}
		return ledger.ReceivePurchase(tx, s.scope, line)
	})
	other := line
	other.LineID = "22222222-2222-2222-2222-222222222222"
	inTx(func(tx context.Context) error { return ledger.ReceivePurchase(tx, s.scope, line) })
	inTx(func(tx context.Context) error { return ledger.ReceivePurchase(tx, s.scope, other) })
	back := inventorycontracts.PurchaseReturn{ItemID: itemID, Kind: "supplier_return", ReturnID: returnID, LineID: line.LineID, Quantity: 1, UnitsPerPresentation: 1, UnitCost: 2}
	inTx(func(tx context.Context) error { return ledger.ReturnPurchase(tx, s.scope, back) })
	inTx(func(tx context.Context) error { return ledger.ReturnPurchase(tx, s.scope, back) })
	balance, movements, sum = state()
	if balance != 17 || movements["entry"] != 2 || movements["supplier_return"] != 1 || sum != 7 {
		t.Fatalf("receipt lines and return: balance=%v movements=%v sum=%v", balance, movements, sum)
	}

	// Documento de una línea: repetir su movimiento viola el índice.
	insertEntry := `INSERT INTO stock_movements(organization_id,location_id,inventory_item_id,movement_type,quantity_delta,balance_after,source_type,source_id)
		VALUES($1,$2,$3,'entry',1,18,'inventory_entry',$4)`
	if _, err := pool.Exec(ctx, insertEntry, s.OrganizationID, s.LocationID, itemID, receiptID); err != nil {
		t.Fatal(err)
	}
	_, err := pool.Exec(ctx, insertEntry, s.OrganizationID, s.LocationID, itemID, receiptID)
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "23505" || pgErr.ConstraintName != "stock_movements_source_event_idx" {
		t.Fatalf("repeated single-line source must violate the identity: %v", err)
	}
}

// Alta de pedidos de delivery con punto en el mapa sobre un pool de 2
// conexiones: la distancia se calcula con la conexión de la transacción. Antes
// cada alta pedía una segunda conexión con la suya tomada y el pool se agotaba.
func TestDeliveryOrderCreatesDoNotExhaustASmallPool(t *testing.T) {
	shared := integrationPool(t)
	s := seedInventoryScope(t, shared)
	config := shared.Config().Copy()
	config.MaxConns = 2
	pool, err := pgxpool.NewWithConfig(context.Background(), config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	if _, err = pool.Exec(context.Background(), `UPDATE locations SET latitude=-12.0464,longitude=-77.0428 WHERE id=$1`, s.LocationID); err != nil {
		t.Fatal(err)
	}
	var productID string
	if err = pool.QueryRow(context.Background(), `INSERT INTO products(organization_id,sku,name,price,active,product_type,quantity_control) VALUES($1,$2,'Ceviche',30,true,'prepared','none') RETURNING id`, s.OrganizationID, fmt.Sprintf("POOL-%d", time.Now().UnixNano())).Scan(&productID); err != nil {
		t.Fatal(err)
	}
	api := New(pool)
	const creates = 8
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	codes := make(chan int, creates)
	var wg sync.WaitGroup
	for range creates {
		wg.Add(1)
		go func() {
			defer wg.Done()
			body := fmt.Sprintf(`{"channel":"delivery","customerName":"Ana","customerPhone":"999123456","address":"Av. Perú 100","reference":"Puerta azul","deliveryFee":5,"deliveryLatitude":-12.05,"deliveryLongitude":-77.04,"items":[{"productId":%q,"qty":1}]}`, productID)
			req := httptest.NewRequest("POST", "/v1/admin/orders", bytes.NewReader([]byte(body)))
			req = req.WithContext(context.WithValue(ctx, scopeKey{}, s))
			rec := httptest.NewRecorder()
			api.createOrder(rec, req)
			codes <- rec.Code
		}()
	}
	wg.Wait()
	close(codes)
	for code := range codes {
		if code != 201 {
			t.Fatalf("delivery create with a small pool: %d", code)
		}
	}
	var distances int
	if err = shared.QueryRow(context.Background(), `SELECT count(*) FROM orders WHERE organization_id=$1 AND delivery_distance_km IS NOT NULL`, s.OrganizationID).Scan(&distances); err != nil || distances != creates {
		t.Fatalf("distance must be stored for every order: %d %v", distances, err)
	}
}
