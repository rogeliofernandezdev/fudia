package application

import (
	"context"
	"fmt"
	"log/slog"
	"sync/atomic"
	"time"

	"github.com/foods-platform/foods-backend/internal/modules/mailing/contracts"
	"github.com/foods-platform/foods-backend/internal/platform/observability"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
)

// ConditionsSnapshot mirrors the DB-backed operational metrics. HTTP error
// rate and latency rules stay for a future collector: they live in process
// metrics, not in the database this evaluator reads.
type ConditionsSnapshot struct {
	OutboxDead                     int
	OutboxOldestAgeSeconds         float64
	LiveSignalOldestAgeSeconds     float64
	LiveSignalStalled              int
	LiveProjectionOldestAgeSeconds float64
	FiscalDead                     int
	FiscalOldestAgeSeconds         float64
	PoolAcquired                   int
	PoolMax                        int
}

type ConditionsSource interface {
	Snapshot(ctx context.Context) (ConditionsSnapshot, error)
}

// AlertStateRepository persists each condition's state shared by replicas.
// Both methods must run inside the evaluator's transaction.
type AlertStateRepository interface {
	// Open returns true when the caller must notify the tripped condition.
	Open(ctx context.Context, key string, quiet time.Duration) (bool, error)
	// Resolve returns true when the caller must notify the resolution.
	Resolve(ctx context.Context, key string) (bool, error)
}

// alertNotifier is the alert capability implemented by Service.
type alertNotifier interface {
	SendOpsAlert(ctx context.Context, in contracts.OpsAlert) error
	AlertsConfigured() (bool, string)
}

// defaultQuiet bounds alert repetition: one email per condition per window.
const defaultQuiet = 30 * time.Minute

const (
	conditionOutboxDead  = "Eventos agotados en bandeja"
	conditionOutboxStall = "Bandeja de salida estancada"
	conditionFiscalDead  = "Comprobantes fiscales agotados"
	conditionFiscalStall = "Emisión fiscal detenida"
	conditionPool        = "Pool PostgreSQL cerca de su límite"
	conditionLiveStall   = "Sincronización en vivo retrasada"

	resolvedDetail = "La condición dejó de cumplirse en la última evaluación."
)

// Alerts evaluates operational conditions and notifies the configured staff.
// The open/resolved state lives in PostgreSQL: the state change and the alert
// email commit in one transaction, so replicas and restarts never duplicate a
// notification and a failed enqueue leaves the state untouched for the next
// pass. A cleared condition sends one resolution email.
type Alerts struct {
	notify alertNotifier
	source ConditionsSource
	states AlertStateRepository
	work   unitofwork.Manager
	quiet  time.Duration

	// warned keeps the "alerts unconfigured" warning to one log line until
	// the configuration changes.
	warned atomic.Bool
}

func NewAlerts(notify alertNotifier, source ConditionsSource, states AlertStateRepository, work unitofwork.Manager) *Alerts {
	return &Alerts{notify: notify, source: source, states: states, work: work, quiet: defaultQuiet}
}

// Unconfigured reports, at call time, whether alerts cannot reach anyone
// (kill-switch off, no transport or no recipients). Exposed as the
// fudia_mailing_alerts_unconfigured gauge.
func (a *Alerts) Unconfigured() bool {
	ok, _ := a.notify.AlertsConfigured()
	return !ok
}

type alertCondition struct {
	key       string
	condition string
	tripped   bool
	detail    string
}

func snapshotConditions(snap ConditionsSnapshot) []alertCondition {
	poolTripped := snap.PoolMax > 0 && float64(snap.PoolAcquired)/float64(snap.PoolMax) > 0.9
	return []alertCondition{
		{key: "live_projection_stalled", condition: "Publicación Firestore retrasada", tripped: snap.LiveProjectionOldestAgeSeconds > 120, detail: fmt.Sprintf("Hay fuentes autorizadas sin confirmación de Firestore desde hace %.0f segundos. El Scheduler conserva y reencola su recuperación.", snap.LiveProjectionOldestAgeSeconds)},
		{key: "live_signals_stalled", condition: conditionLiveStall, tripped: snap.LiveSignalOldestAgeSeconds > 120 || snap.LiveSignalStalled > 0, detail: fmt.Sprintf("La señal pendiente más antigua lleva %.0f segundos; %d señales acumulan al menos cinco fallos de envío. Se conservan para reintento.", snap.LiveSignalOldestAgeSeconds, snap.LiveSignalStalled)},
		{key: "outbox_dead", condition: conditionOutboxDead, tripped: snap.OutboxDead > 0, detail: fmt.Sprintf("Hay %d eventos que agotaron sus intentos y requieren revisión.", snap.OutboxDead)},
		{key: "outbox_stalled", condition: conditionOutboxStall, tripped: snap.OutboxOldestAgeSeconds > 300, detail: fmt.Sprintf("El evento pendiente más antiguo lleva %.0f segundos sin entregarse.", snap.OutboxOldestAgeSeconds)},
		{key: "fiscal_dead", condition: conditionFiscalDead, tripped: snap.FiscalDead > 0, detail: fmt.Sprintf("Hay %d comprobantes que agotaron su presupuesto de reintentos.", snap.FiscalDead)},
		{key: "fiscal_stalled", condition: conditionFiscalStall, tripped: snap.FiscalOldestAgeSeconds > 300, detail: fmt.Sprintf("El comprobante pendiente más antiguo lleva %.0f segundos sin respuesta del proveedor.", snap.FiscalOldestAgeSeconds)},
		{key: "pool_saturated", condition: conditionPool, tripped: poolTripped, detail: fmt.Sprintf("El pool usa %d de %d conexiones.", snap.PoolAcquired, snap.PoolMax)},
	}
}

// Evaluate applies every condition. Without a usable configuration it logs a
// single warning and leaves the stored state untouched, so the alerts fire
// once mailing is configured instead of being silently marked as notified.
func (a *Alerts) Evaluate(ctx context.Context) error {
	if ok, reason := a.notify.AlertsConfigured(); !ok {
		if a.warned.CompareAndSwap(false, true) {
			slog.WarnContext(ctx, "mailing_alerts_unconfigured", "reason", reason)
		}
		return nil
	}
	a.warned.Store(false)
	snap, err := a.source.Snapshot(ctx)
	if err != nil {
		return err
	}
	for _, condition := range snapshotConditions(snap) {
		if err := a.apply(ctx, condition); err != nil {
			attrs := append([]any{"condition_key", condition.key}, observability.ErrorAttrs(err)...)
			slog.WarnContext(ctx, "mailing_alert_transition_failed", attrs...)
		}
	}
	return nil
}

func (a *Alerts) apply(ctx context.Context, condition alertCondition) error {
	tx, err := a.work.Begin(ctx, unitofwork.Options{})
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var notify bool
	if condition.tripped {
		notify, err = a.states.Open(tx.Context(), condition.key, a.quiet)
	} else {
		notify, err = a.states.Resolve(tx.Context(), condition.key)
	}
	if err != nil || !notify {
		return err
	}
	alert := contracts.OpsAlert{Condition: condition.condition, Detail: condition.detail}
	if !condition.tripped {
		alert.Resolved, alert.Detail = true, resolvedDetail
	}
	if err = a.notify.SendOpsAlert(tx.Context(), alert); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
