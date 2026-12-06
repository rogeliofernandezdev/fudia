package httpapi

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"strings"
	"testing"
	"time"

	deliveryapp "github.com/foods-platform/foods-backend/internal/modules/delivery/application"
	deliverypg "github.com/foods-platform/foods-backend/internal/modules/delivery/infrastructure/postgres"
	"github.com/foods-platform/foods-backend/internal/platform/realtime"
)

func TestCourierNotificationsExcludeGPSAndRevokeOldLinks(t *testing.T) {
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	var orderID, partnerID, dispatchID, token string
	if err := pool.QueryRow(ctx, `INSERT INTO orders(organization_id,location_id,channel,status) VALUES($1,$2,'delivery','preparando') RETURNING id::text`, s.OrganizationID, s.LocationID).Scan(&orderID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO delivery_partners(name,whatsapp_phone,priority) VALUES('Central de prueba',$1,1) RETURNING id::text`, fmt.Sprintf("519%08d", time.Now().UnixNano()%100000000)).Scan(&partnerID); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		pool.Exec(context.Background(), `DELETE FROM delivery_dispatches WHERE order_id=$1`, orderID)
		pool.Exec(context.Background(), `DELETE FROM delivery_partners WHERE id=$1`, partnerID)
	})
	if err := pool.QueryRow(ctx, `INSERT INTO delivery_dispatches(organization_id,location_id,order_id,status,accepted_partner_id,courier_name,courier_token,courier_assigned_at) VALUES($1,$2,$3,'accepted',$4,'Motorizado',replace(gen_random_uuid()::text,'-',''),now()) RETURNING id::text,courier_token`, s.OrganizationID, s.LocationID, orderID, partnerID).Scan(&dispatchID, &token); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO delivery_dispatch_offers(organization_id,location_id,dispatch_id,partner_id,round,priority,status) VALUES($1,$2,$3,$4,1,1,'accepted')`, s.OrganizationID, s.LocationID, dispatchID, partnerID); err != nil {
		t.Fatal(err)
	}
	repo := deliverypg.New(pool)
	authorized, err := repo.CourierLiveScope(ctx, token)
	if err != nil || authorized.DispatchID != dispatchID {
		t.Fatalf("scope: %+v %v", authorized, err)
	}
	hub := realtime.NewHub()
	go realtime.Listen(ctx, pool, hub, slog.New(slog.NewTextHandler(io.Discard, nil)))
	deadline := time.Now().Add(5 * time.Second)
	for !hub.Ready() {
		if time.Now().After(deadline) {
			t.Fatal("listener unavailable")
		}
		time.Sleep(time.Millisecond)
	}
	topics, unsubscribe := hub.Subscribe(s.OrganizationID, s.LocationID)
	defer unsubscribe()
	collect := func() []string {
		var out []string
		timer := time.NewTimer(150 * time.Millisecond)
		defer timer.Stop()
		for {
			select {
			case topic := <-topics:
				out = append(out, topic)
			case <-timer.C:
				return out
			}
		}
	}
	if _, err := pool.Exec(ctx, `UPDATE delivery_dispatches SET courier_latitude=-12,courier_longitude=-77,courier_located_at=now() WHERE id=$1`, dispatchID); err != nil {
		t.Fatal(err)
	}
	for _, topic := range collect() {
		if strings.HasPrefix(topic, "courier.") {
			t.Fatalf("GPS caused panel reread: %s", topic)
		}
	}
	if _, err := pool.Exec(ctx, `UPDATE orders SET status='listo' WHERE id=$1`, orderID); err != nil {
		t.Fatal(err)
	}
	want := "courier." + dispatchID
	if got := collect(); !strings.Contains(strings.Join(got, ","), want) {
		t.Fatalf("order change missing assignment signal: %v", got)
	}
	if _, err := pool.Exec(ctx, `UPDATE delivery_dispatches SET courier_token=replace(gen_random_uuid()::text,'-','') WHERE id=$1`, dispatchID); err != nil {
		t.Fatal(err)
	}
	if got := collect(); !strings.Contains(strings.Join(got, ","), want) {
		t.Fatalf("revocation missing: %v", got)
	}
	if _, err := repo.CourierLiveScope(ctx, token); err != deliveryapp.ErrNotFound {
		t.Fatalf("old capability still works: %v", err)
	}
}
