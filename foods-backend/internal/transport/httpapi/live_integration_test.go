package httpapi

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"testing"
	"time"

	"github.com/foods-platform/foods-backend/internal/platform/realtime"
)

// Un cambio confirmado en una tabla operativa llega al local por el canal en
// vivo, una sola vez por tema y transacción, y no llega a otro local.
func TestLiveChangesReachOnlyTheirLocationAfterCommit(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	other := seedInventoryScope(t, pool)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	hub := realtime.NewHub()
	go realtime.Listen(ctx, pool, hub, slog.New(slog.NewTextHandler(io.Discard, nil)))
	deadline := time.Now().Add(5 * time.Second)
	for !hub.Ready() {
		if time.Now().After(deadline) {
			t.Fatal("listener did not start")
		}
		time.Sleep(10 * time.Millisecond)
	}
	topics, unsubscribe := hub.Subscribe(s.OrganizationID, s.LocationID)
	defer unsubscribe()
	foreign, unsubscribeForeign := hub.Subscribe(other.OrganizationID, other.LocationID)
	defer unsubscribeForeign()

	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for range 3 {
		if _, err = tx.Exec(ctx, `INSERT INTO orders(organization_id,location_id,channel,status) VALUES($1,$2,'mostrador','nuevo')`, s.OrganizationID, s.LocationID); err != nil {
			t.Fatal(err)
		}
	}
	select {
	case topic := <-topics:
		t.Fatalf("changes must not be announced before commit, got %q", topic)
	case <-time.After(150 * time.Millisecond):
	}
	if err = tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	select {
	case topic := <-topics:
		if topic != "orders" {
			t.Fatalf("expected orders, got %q", topic)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("change did not arrive")
	}
	select {
	case topic := <-topics:
		t.Fatalf("one transaction must announce each topic once, got another %q", topic)
	case topic := <-foreign:
		t.Fatalf("another company must not receive %q", topic)
	case <-time.After(200 * time.Millisecond):
	}
}

// Los temas de 000159: un cambio de accesos llega a todos los locales de la
// empresa (cada sesión vuelve a leer su contexto) y las tarifas de delivery solo
// al local que las cambió. Ninguno llega a otra empresa.
func TestLiveAccessReachesEveryLocationAndDeliveryOnlyItsOwn(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	other := seedInventoryScope(t, pool)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	var secondLocation string
	if err := pool.QueryRow(ctx, `INSERT INTO locations(organization_id,name,code,address) VALUES($1,'Terraza',$2,'') RETURNING id`,
		s.OrganizationID, fmt.Sprintf("S%d", time.Now().UnixNano()%1000000)).Scan(&secondLocation); err != nil {
		t.Fatal(err)
	}
	hub := realtime.NewHub()
	go realtime.Listen(ctx, pool, hub, slog.New(slog.NewTextHandler(io.Discard, nil)))
	deadline := time.Now().Add(5 * time.Second)
	for !hub.Ready() {
		if time.Now().After(deadline) {
			t.Fatal("listener did not start")
		}
		time.Sleep(10 * time.Millisecond)
	}
	here, stopHere := hub.Subscribe(s.OrganizationID, s.LocationID)
	defer stopHere()
	second, stopSecond := hub.Subscribe(s.OrganizationID, secondLocation)
	defer stopSecond()
	foreign, stopForeign := hub.Subscribe(other.OrganizationID, other.LocationID)
	defer stopForeign()
	expect := func(name string, ch <-chan string, want string) {
		t.Helper()
		select {
		case topic := <-ch:
			if topic != want {
				t.Fatalf("%s: expected %q, got %q", name, want, topic)
			}
		case <-time.After(5 * time.Second):
			t.Fatalf("%s: %q did not arrive", name, want)
		}
	}
	silent := func() {
		t.Helper()
		select {
		case topic := <-here:
			t.Fatalf("unexpected %q in the location", topic)
		case topic := <-second:
			t.Fatalf("unexpected %q in the second location", topic)
		case topic := <-foreign:
			t.Fatalf("another company must not receive %q", topic)
		case <-time.After(200 * time.Millisecond):
		}
	}

	var roleID string
	if err := pool.QueryRow(ctx, `INSERT INTO roles(organization_id,name,permissions,menu_access) VALUES($1,'Almacén',ARRAY['inventory.read'],ARRAY['inventario']) RETURNING id`, s.OrganizationID).Scan(&roleID); err != nil {
		t.Fatal(err)
	}
	expect("role", here, "access")
	expect("role", second, "access")
	silent()
	if _, err := pool.Exec(ctx, `INSERT INTO user_roles(user_id,role_id,location_id) VALUES($1,$2,$3)`, s.UserID, roleID, secondLocation); err != nil {
		t.Fatal(err)
	}
	expect("assignment", here, "access")
	expect("assignment", second, "access")
	silent()
	if _, err := pool.Exec(ctx, `DELETE FROM user_roles WHERE role_id=$1`, roleID); err != nil {
		t.Fatal(err)
	}
	expect("revocation", here, "access")
	expect("revocation", second, "access")
	silent()

	if _, err := pool.Exec(ctx, `INSERT INTO delivery_fee_tiers(organization_id,location_id,max_distance_km,fee) VALUES($1,$2,3,5),($1,$2,6,8)`, s.OrganizationID, s.LocationID); err != nil {
		t.Fatal(err)
	}
	expect("fees", here, "delivery")
	silent()
}
