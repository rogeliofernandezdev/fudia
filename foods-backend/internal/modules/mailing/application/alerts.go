package application

import (
	"context"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"github.com/foods-platform/foods-backend/internal/modules/mailing/contracts"
)

// ConditionsSnapshot mirrors the DB-backed operational metrics. HTTP error
// rate and latency rules stay for a future collector: they live in process
// metrics, not in the database this evaluator reads.
type ConditionsSnapshot struct {
	OutboxDead             int
	OutboxOldestAgeSeconds float64
	FiscalDead             int
	FiscalOldestAgeSeconds float64
	PoolAcquired           int
	PoolMax                int
}

type ConditionsSource interface {
	Snapshot(ctx context.Context) (ConditionsSnapshot, error)
}

// opsNotifier is the published alert capability implemented by Service.
type opsNotifier interface {
	SendOpsAlert(ctx context.Context, in contracts.OpsAlert) error
}

// defaultQuiet bounds alert repetition: one email per condition per window.
const defaultQuiet = 30 * time.Minute

const (
	conditionOutboxDead  = "Eventos agotados en bandeja"
	conditionOutboxStall = "Bandeja de salida estancada"
	conditionFiscalDead  = "Comprobantes fiscales agotados"
	conditionFiscalStall = "Emisión fiscal detenida"
	conditionPool        = "Pool PostgreSQL cerca de su límite"
)

// Alerts evaluates operational conditions and notifies the configured staff.
// Deduplication is per instance in memory: with more than one replica the same
// condition may notify twice within the window, which is acceptable for
// informational alerts and avoids a shared state table.
type Alerts struct {
	notify opsNotifier
	source ConditionsSource
	quiet  time.Duration
	now    func() time.Time

	mu   sync.Mutex
	last map[string]time.Time
}

func NewAlerts(notify opsNotifier, source ConditionsSource) *Alerts {
	return &Alerts{notify: notify, source: source, quiet: defaultQuiet, now: time.Now, last: map[string]time.Time{}}
}

type alertCondition struct {
	key       string
	condition string
	tripped   bool
	detail    string
}

func snapshotConditions(snap ConditionsSnapshot) []alertCondition {
	conditions := []alertCondition{
		{key: "outbox_dead", condition: conditionOutboxDead, tripped: snap.OutboxDead > 0, detail: fmt.Sprintf("Hay %d eventos que agotaron sus intentos y requieren revisión.", snap.OutboxDead)},
		{key: "outbox_stalled", condition: conditionOutboxStall, tripped: snap.OutboxOldestAgeSeconds > 300, detail: fmt.Sprintf("El evento pendiente más antiguo lleva %.0f segundos sin entregarse.", snap.OutboxOldestAgeSeconds)},
		{key: "fiscal_dead", condition: conditionFiscalDead, tripped: snap.FiscalDead > 0, detail: fmt.Sprintf("Hay %d comprobantes que agotaron su presupuesto de reintentos.", snap.FiscalDead)},
		{key: "fiscal_stalled", condition: conditionFiscalStall, tripped: snap.FiscalOldestAgeSeconds > 300, detail: fmt.Sprintf("El comprobante pendiente más antiguo lleva %.0f segundos sin respuesta del proveedor.", snap.FiscalOldestAgeSeconds)},
	}
	if snap.PoolMax > 0 && float64(snap.PoolAcquired)/float64(snap.PoolMax) > 0.9 {
		conditions = append(conditions, alertCondition{key: "pool_saturated", condition: conditionPool, tripped: true, detail: fmt.Sprintf("El pool usa %d de %d conexiones.", snap.PoolAcquired, snap.PoolMax)})
	}
	return conditions
}

// Evaluate notifies once per tripped condition inside the quiet window. A
// notification that fails to enqueue releases its slot so the next evaluation
// retries instead of silencing the condition for the whole window.
func (a *Alerts) Evaluate(ctx context.Context) error {
	snap, err := a.source.Snapshot(ctx)
	if err != nil {
		return err
	}
	for _, condition := range snapshotConditions(snap) {
		if !condition.tripped {
			continue
		}
		if !a.claim(condition.key) {
			continue
		}
		if err = a.notify.SendOpsAlert(ctx, contracts.OpsAlert{Condition: condition.condition, Detail: condition.detail}); err != nil {
			a.release(condition.key)
			slog.WarnContext(ctx, "mailing_alert_enqueue_failed", "condition", condition.condition, "error", err.Error())
		}
	}
	return nil
}

// claim reserves the quiet window slot for a condition.
func (a *Alerts) claim(key string) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	if last, ok := a.last[key]; ok && a.now().Sub(last) < a.quiet {
		return false
	}
	a.last[key] = a.now()
	return true
}

func (a *Alerts) release(key string) {
	a.mu.Lock()
	defer a.mu.Unlock()
	delete(a.last, key)
}
