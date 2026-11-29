package application

import (
	"context"
	"testing"
	"time"

	"github.com/foods-platform/foods-backend/internal/modules/mailing/contracts"
)

type fakeSource struct{ snapshot ConditionsSnapshot }

func (f fakeSource) Snapshot(context.Context) (ConditionsSnapshot, error) {
	return f.snapshot, nil
}

type fakeNotifier struct {
	calls []contracts.OpsAlert
	fail  bool
}

func (f *fakeNotifier) SendOpsAlert(_ context.Context, in contracts.OpsAlert) error {
	if f.fail {
		return errFake
	}
	f.calls = append(f.calls, in)
	return nil
}

var errFake = fakeError{}

type fakeError struct{}

func (fakeError) Error() string { return "enqueue failed" }

func newTestAlerts(notify *fakeNotifier, source ConditionsSource) *Alerts {
	alerts := NewAlerts(notify, source)
	alerts.now = func() time.Time { return time.Unix(0, 0).UTC() }
	return alerts
}

func TestAlertsNotifyOncePerQuietWindow(t *testing.T) {
	notify := &fakeNotifier{}
	source := fakeSource{snapshot: ConditionsSnapshot{OutboxDead: 3}}
	alerts := newTestAlerts(notify, source)
	ctx := context.Background()
	for range 3 {
		if err := alerts.Evaluate(ctx); err != nil {
			t.Fatal(err)
		}
	}
	if len(notify.calls) != 1 {
		t.Fatalf("quiet window broken: %d notifications", len(notify.calls))
	}
	// La ventana vence y vuelve a notificar una sola vez.
	alerts.now = func() time.Time { return time.Unix(0, 0).UTC().Add(defaultQuiet + time.Minute) }
	for range 2 {
		if err := alerts.Evaluate(ctx); err != nil {
			t.Fatal(err)
		}
	}
	if len(notify.calls) != 2 {
		t.Fatalf("expected a second notification, got %d", len(notify.calls))
	}
	if notify.calls[0].Condition != conditionOutboxDead {
		t.Fatalf("condition=%q", notify.calls[0].Condition)
	}
}

func TestAlertsEvaluateMultipleConditions(t *testing.T) {
	notify := &fakeNotifier{}
	source := fakeSource{snapshot: ConditionsSnapshot{OutboxDead: 1, OutboxOldestAgeSeconds: 900, FiscalDead: 2, PoolAcquired: 95, PoolMax: 100}}
	alerts := newTestAlerts(notify, source)
	if err := alerts.Evaluate(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(notify.calls) != 4 {
		t.Fatalf("expected outbox dead, stalled, fiscal dead and pool, got %d: %+v", len(notify.calls), notify.calls)
	}
	// La siguiente pasada dentro de la ventana no repite.
	if err := alerts.Evaluate(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(notify.calls) != 4 {
		t.Fatalf("quiet window broken: %d", len(notify.calls))
	}
}

func TestAlertsHealthySnapshotStaysSilent(t *testing.T) {
	notify := &fakeNotifier{}
	alerts := newTestAlerts(notify, fakeSource{snapshot: ConditionsSnapshot{PoolAcquired: 2, PoolMax: 100}})
	if err := alerts.Evaluate(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(notify.calls) != 0 {
		t.Fatalf("healthy snapshot notified %+v", notify.calls)
	}
}

func TestAlertsReleaseSlotOnFailure(t *testing.T) {
	notify := &fakeNotifier{fail: true}
	alerts := newTestAlerts(notify, fakeSource{snapshot: ConditionsSnapshot{OutboxDead: 1}})
	if err := alerts.Evaluate(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(notify.calls) != 0 {
		t.Fatal("failing notifier must not count as delivered")
	}
	// El fallo liberó la ventana: al reintentar vuelve a intentar el aviso.
	notify.fail = false
	if err := alerts.Evaluate(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(notify.calls) != 1 {
		t.Fatalf("released slot should notify on retry, got %d", len(notify.calls))
	}
}

func TestSnapshotConditionsPoolThreshold(t *testing.T) {
	conditions := snapshotConditions(ConditionsSnapshot{PoolAcquired: 91, PoolMax: 100})
	tripped := 0
	for _, condition := range conditions {
		if condition.tripped {
			tripped++
		}
	}
	if tripped != 1 || conditions[len(conditions)-1].key != "pool_saturated" {
		t.Fatalf("expected only pool tripped, got %+v", conditions)
	}
	under := snapshotConditions(ConditionsSnapshot{PoolAcquired: 89, PoolMax: 100})
	for _, condition := range under {
		if condition.tripped {
			t.Fatalf("pool under threshold must not trip: %+v", condition)
		}
	}
}
