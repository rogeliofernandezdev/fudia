package application

import (
	"context"
	"testing"
	"time"

	"github.com/foods-platform/foods-backend/internal/modules/mailing/contracts"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
)

type fakeSource struct{ snapshot ConditionsSnapshot }

func (f *fakeSource) Snapshot(context.Context) (ConditionsSnapshot, error) {
	return f.snapshot, nil
}

type fakeNotifier struct {
	calls        []contracts.OpsAlert
	fail         bool
	unconfigured string
}

func (f *fakeNotifier) SendOpsAlert(_ context.Context, in contracts.OpsAlert) error {
	if f.fail {
		return errFake
	}
	f.calls = append(f.calls, in)
	return nil
}

func (f *fakeNotifier) AlertsConfigured() (bool, string) {
	return f.unconfigured == "", f.unconfigured
}

var errFake = fakeError{}

type fakeError struct{}

func (fakeError) Error() string { return "enqueue failed" }

// fakeWork applies staged state changes only on commit, like a transaction.
type fakeWork struct{ states *fakeStates }
type fakeTx struct {
	ctx    context.Context
	states *fakeStates
}

func (w fakeWork) Begin(ctx context.Context, _ unitofwork.Options) (unitofwork.Transaction, error) {
	w.states.staged = map[string]fakeState{}
	return &fakeTx{ctx: ctx, states: w.states}, nil
}
func (t *fakeTx) Context() context.Context { return t.ctx }
func (t *fakeTx) Commit(context.Context) error {
	for key, state := range t.states.staged {
		t.states.rows[key] = state
	}
	t.states.staged = nil
	return nil
}
func (t *fakeTx) Rollback(context.Context) error { t.states.staged = nil; return nil }

type fakeState struct {
	open     bool
	notified time.Time
}

type fakeStates struct {
	rows   map[string]fakeState
	staged map[string]fakeState
	now    time.Time
}

func (f *fakeStates) Open(_ context.Context, key string, quiet time.Duration) (bool, error) {
	row, ok := f.rows[key]
	if ok && row.open && f.now.Sub(row.notified) < quiet {
		return false, nil
	}
	f.staged[key] = fakeState{open: true, notified: f.now}
	return true, nil
}

func (f *fakeStates) Resolve(_ context.Context, key string) (bool, error) {
	row, ok := f.rows[key]
	if !ok || !row.open {
		return false, nil
	}
	f.staged[key] = fakeState{open: false, notified: row.notified}
	return true, nil
}

func newTestAlerts(notify *fakeNotifier, source ConditionsSource) (*Alerts, *fakeStates) {
	states := &fakeStates{rows: map[string]fakeState{}, now: time.Unix(0, 0).UTC()}
	return NewAlerts(notify, source, states, fakeWork{states}), states
}

func TestAlertsNotifyOncePerQuietWindow(t *testing.T) {
	notify := &fakeNotifier{}
	alerts, states := newTestAlerts(notify, &fakeSource{snapshot: ConditionsSnapshot{OutboxDead: 3}})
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
	states.now = states.now.Add(defaultQuiet + time.Minute)
	for range 2 {
		if err := alerts.Evaluate(ctx); err != nil {
			t.Fatal(err)
		}
	}
	if len(notify.calls) != 2 || notify.calls[0].Condition != conditionOutboxDead || notify.calls[1].Resolved {
		t.Fatalf("expected a second open notification, got %+v", notify.calls)
	}
}

func TestAlertsSharedStateSurvivesRestart(t *testing.T) {
	notify := &fakeNotifier{}
	source := &fakeSource{snapshot: ConditionsSnapshot{FiscalDead: 1}}
	first, states := newTestAlerts(notify, source)
	if err := first.Evaluate(context.Background()); err != nil {
		t.Fatal(err)
	}
	// Otra réplica o un reinicio comparte el estado persistido: no repite.
	second := NewAlerts(notify, source, states, fakeWork{states})
	if err := second.Evaluate(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(notify.calls) != 1 {
		t.Fatalf("restart duplicated the alert: %+v", notify.calls)
	}
}

func TestAlertsSendResolutionOnce(t *testing.T) {
	notify := &fakeNotifier{}
	source := &fakeSource{snapshot: ConditionsSnapshot{OutboxOldestAgeSeconds: 900}}
	alerts, _ := newTestAlerts(notify, source)
	ctx := context.Background()
	if err := alerts.Evaluate(ctx); err != nil {
		t.Fatal(err)
	}
	source.snapshot = ConditionsSnapshot{}
	for range 2 {
		if err := alerts.Evaluate(ctx); err != nil {
			t.Fatal(err)
		}
	}
	if len(notify.calls) != 2 || !notify.calls[1].Resolved || notify.calls[1].Condition != conditionOutboxStall || notify.calls[1].Detail != resolvedDetail {
		t.Fatalf("expected one open and one resolution, got %+v", notify.calls)
	}
	// Reaparece: es una apertura nueva y vuelve a avisar.
	source.snapshot = ConditionsSnapshot{OutboxOldestAgeSeconds: 900}
	if err := alerts.Evaluate(ctx); err != nil {
		t.Fatal(err)
	}
	if len(notify.calls) != 3 || notify.calls[2].Resolved {
		t.Fatalf("reopened condition must notify: %+v", notify.calls)
	}
}

func TestAlertsEvaluateMultipleConditions(t *testing.T) {
	notify := &fakeNotifier{}
	alerts, _ := newTestAlerts(notify, &fakeSource{snapshot: ConditionsSnapshot{OutboxDead: 1, OutboxOldestAgeSeconds: 900, FiscalDead: 2, PoolAcquired: 95, PoolMax: 100}})
	if err := alerts.Evaluate(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(notify.calls) != 4 {
		t.Fatalf("expected outbox dead, stalled, fiscal dead and pool, got %d: %+v", len(notify.calls), notify.calls)
	}
	if err := alerts.Evaluate(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(notify.calls) != 4 {
		t.Fatalf("quiet window broken: %d", len(notify.calls))
	}
}

func TestAlertsHealthySnapshotStaysSilent(t *testing.T) {
	notify := &fakeNotifier{}
	alerts, _ := newTestAlerts(notify, &fakeSource{snapshot: ConditionsSnapshot{PoolAcquired: 2, PoolMax: 100}})
	if err := alerts.Evaluate(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(notify.calls) != 0 {
		t.Fatalf("healthy snapshot notified %+v", notify.calls)
	}
}

func TestLiveSignalDelayAndRepeatedFailuresAlertAndResolve(t *testing.T) {
	for _, snapshot := range []ConditionsSnapshot{{LiveSignalOldestAgeSeconds: 121}, {LiveSignalStalled: 1}} {
		notify := &fakeNotifier{}
		source := &fakeSource{snapshot: snapshot}
		alerts, _ := newTestAlerts(notify, source)
		for range 2 {
			if err := alerts.Evaluate(context.Background()); err != nil {
				t.Fatal(err)
			}
		}
		if len(notify.calls) != 1 || notify.calls[0].Condition != conditionLiveStall || notify.calls[0].Resolved {
			t.Fatalf("expected one live backlog alert: %+v", notify.calls)
		}
		source.snapshot = ConditionsSnapshot{}
		if err := alerts.Evaluate(context.Background()); err != nil {
			t.Fatal(err)
		}
		if len(notify.calls) != 2 || !notify.calls[1].Resolved {
			t.Fatal("recovery must resolve the alert once")
		}
	}
}

func TestProjectionDelayAlertsIndependentlyOfAcceptedSignals(t *testing.T) {
	notify := &fakeNotifier{}
	source := &fakeSource{snapshot: ConditionsSnapshot{LiveProjectionOldestAgeSeconds: 180}}
	alerts, _ := newTestAlerts(notify, source)
	for range 2 {
		if err := alerts.Evaluate(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	if len(notify.calls) != 1 || notify.calls[0].Condition != "Publicación Firestore retrasada" {
		t.Fatalf("expected one downstream alert: %+v", notify.calls)
	}
	source.snapshot = ConditionsSnapshot{}
	if err := alerts.Evaluate(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(notify.calls) != 2 || !notify.calls[1].Resolved {
		t.Fatal("projection recovery must resolve once")
	}
}

func TestAlertsFailedEnqueueKeepsStateForRetry(t *testing.T) {
	notify := &fakeNotifier{fail: true}
	alerts, states := newTestAlerts(notify, &fakeSource{snapshot: ConditionsSnapshot{OutboxDead: 1}})
	if err := alerts.Evaluate(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(notify.calls) != 0 || len(states.rows) != 0 {
		t.Fatalf("failed enqueue must roll the state back: %+v %+v", notify.calls, states.rows)
	}
	notify.fail = false
	if err := alerts.Evaluate(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(notify.calls) != 1 {
		t.Fatalf("retry should notify, got %d", len(notify.calls))
	}
}

func TestAlertsUnconfiguredWarnsAndKeepsState(t *testing.T) {
	notify := &fakeNotifier{unconfigured: "no_recipients"}
	alerts, states := newTestAlerts(notify, &fakeSource{snapshot: ConditionsSnapshot{OutboxDead: 1}})
	if !alerts.Unconfigured() {
		t.Fatal("gauge must report the missing configuration")
	}
	for range 2 {
		if err := alerts.Evaluate(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	if !alerts.warned.Load() || len(states.rows) != 0 || len(notify.calls) != 0 {
		t.Fatalf("unconfigured alerts must warn and leave state untouched: %+v", states.rows)
	}
	// Configurado después: la condición abierta se avisa normalmente.
	notify.unconfigured = ""
	if err := alerts.Evaluate(context.Background()); err != nil {
		t.Fatal(err)
	}
	if alerts.Unconfigured() || alerts.warned.Load() || len(notify.calls) != 1 {
		t.Fatalf("configured alerts must notify: %+v", notify.calls)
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
	if tripped != 1 || !conditions[len(conditions)-1].tripped || conditions[len(conditions)-1].key != "pool_saturated" {
		t.Fatalf("expected only pool tripped, got %+v", conditions)
	}
	under := snapshotConditions(ConditionsSnapshot{PoolAcquired: 89, PoolMax: 100})
	for _, condition := range under {
		if condition.tripped {
			t.Fatalf("pool under threshold must not trip: %+v", condition)
		}
	}
}
