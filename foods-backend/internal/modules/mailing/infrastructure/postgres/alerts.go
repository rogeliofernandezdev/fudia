package postgres

import (
	"context"
	"errors"
	"time"

	"github.com/foods-platform/foods-backend/internal/platform/database"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// AlertStates persists the open/resolved state of each operational condition
// so replicas and restarts share one notification decision. Both methods take
// the row lock inside the caller's transaction: the alert email is enqueued in
// that same transaction, and a concurrent evaluator waits and then sees the
// committed decision.
type AlertStates struct{ db *pgxpool.Pool }

func NewAlertStates(db *pgxpool.Pool) *AlertStates { return &AlertStates{db: db} }

// Open records a tripped condition. It returns true when the caller must
// notify: the condition is new, reopened after a resolution, or its quiet
// window elapsed since the last notification.
func (r *AlertStates) Open(ctx context.Context, key string, quiet time.Duration) (bool, error) {
	var notify bool
	err := database.ExecutorFor(ctx, r.db).QueryRow(ctx, `
		INSERT INTO mailing_alert_states AS s (condition_key,state,opened_at,last_notified_at)
		VALUES ($1,'open',now(),now())
		ON CONFLICT (condition_key) DO UPDATE SET
		  state='open',
		  opened_at=CASE WHEN s.state='resolved' THEN now() ELSE s.opened_at END,
		  resolved_at=NULL,
		  last_notified_at=now(),
		  updated_at=now()
		WHERE s.state='resolved' OR s.last_notified_at IS NULL OR s.last_notified_at<=now()-make_interval(secs=>$2)
		RETURNING true`, key, quiet.Seconds()).Scan(&notify)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	return notify, err
}

// Resolve closes an open condition. It returns true exactly once per opening,
// to the evaluator that must send the resolution email.
func (r *AlertStates) Resolve(ctx context.Context, key string) (bool, error) {
	var notify bool
	err := database.ExecutorFor(ctx, r.db).QueryRow(ctx, `
		UPDATE mailing_alert_states SET state='resolved', resolved_at=now(), updated_at=now()
		WHERE condition_key=$1 AND state='open'
		RETURNING last_notified_at IS NOT NULL`, key).Scan(&notify)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	return notify, err
}
