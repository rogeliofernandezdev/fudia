package httpapi

import (
	"context"
	"io"
	"log/slog"
	"testing"
	"time"

	"github.com/foods-platform/foods-backend/internal/platform/realtime"
)

func TestCustomerChangesNotifyCompanyOnlyAfterCommit(t *testing.T) {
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
	local, closeLocal := hub.Subscribe(s.OrganizationID, s.LocationID)
	defer closeLocal()
	company, closeCompany := hub.Subscribe(s.OrganizationID, "another-local")
	defer closeCompany()
	foreign, closeForeign := hub.Subscribe(other.OrganizationID, other.LocationID)
	defer closeForeign()
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	var customerID string
	if err = tx.QueryRow(ctx, `INSERT INTO customers(organization_id,display_name) VALUES($1,'Cliente de prueba') RETURNING id::text`, s.OrganizationID).Scan(&customerID); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(ctx, `INSERT INTO customer_addresses(organization_id,customer_id,address) VALUES($1,$2,'Dirección de prueba')`, s.OrganizationID, customerID); err != nil {
		t.Fatal(err)
	}
	select {
	case topic := <-local:
		t.Fatalf("uncommitted change: %s", topic)
	case <-time.After(100 * time.Millisecond):
	}
	if err = tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	for _, topics := range []<-chan string{local, company} {
		select {
		case topic := <-topics:
			if topic != "customers" {
				t.Fatalf("unexpected topic %q", topic)
			}
		case <-time.After(5 * time.Second):
			t.Fatal("customer change not received")
		}
	}
	select {
	case topic := <-foreign:
		t.Fatalf("another company received %q", topic)
	case topic := <-local:
		t.Fatalf("duplicate event %q", topic)
	case <-time.After(100 * time.Millisecond):
	}
}
