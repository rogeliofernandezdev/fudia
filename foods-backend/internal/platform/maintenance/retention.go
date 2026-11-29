// Package maintenance holds bounded housekeeping over the durable outboxes and
// the idempotency journal: retention of terminal rows and the audited manual
// requeue of exhausted items. It runs plain SQL over those tables and never
// imports business modules, creates payments or issues fiscal numbers.
package maintenance

import (
	"context"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	DefaultNoticeRetentionDays    = 90
	DefaultMailRetentionDays      = 90
	DefaultOperationRetentionDays = 180

	// MinOperationRetention keeps the idempotency journal well beyond the
	// client retry window (the admin web journal keeps an uncertain attempt
	// for fifteen minutes). Shorter configured values are raised to it.
	MinOperationRetention = 24 * time.Hour

	defaultBatchSize  = 500
	defaultMaxBatches = 20
)

// RetentionPolicy sets how long terminal rows are kept. Zero disables the
// cleanup of that group. Notices covers customer_notices and the delivery
// partner outbox; Mail covers mailing_messages; Operations covers completed
// operation_requests.
type RetentionPolicy struct {
	Notices, Mail, Operations time.Duration
	BatchSize, MaxBatches     int
}

// RetentionFromEnv reads FUDIA_RETENTION_NOTICE_DAYS, FUDIA_RETENTION_MAIL_DAYS
// and FUDIA_RETENTION_OPERATION_DAYS. Missing or invalid values keep the
// conservative defaults (90/90/180 days); 0 disables that cleanup.
func RetentionFromEnv(lookup func(string) string) RetentionPolicy {
	days := func(key string, fallback int) time.Duration {
		value := fallback
		if raw := strings.TrimSpace(lookup(key)); raw != "" {
			if parsed, err := strconv.Atoi(raw); err == nil && parsed >= 0 {
				value = parsed
			}
		}
		return time.Duration(value) * 24 * time.Hour
	}
	return RetentionPolicy{
		Notices:    days("FUDIA_RETENTION_NOTICE_DAYS", DefaultNoticeRetentionDays),
		Mail:       days("FUDIA_RETENTION_MAIL_DAYS", DefaultMailRetentionDays),
		Operations: days("FUDIA_RETENTION_OPERATION_DAYS", DefaultOperationRetentionDays),
	}
}

// RetentionReport counts deleted rows per target for logs and tests.
type RetentionReport map[string]int64

type Retention struct {
	pool   *pgxpool.Pool
	policy RetentionPolicy
}

func NewRetention(pool *pgxpool.Pool, policy RetentionPolicy) *Retention {
	if policy.BatchSize < 1 {
		policy.BatchSize = defaultBatchSize
	}
	if policy.MaxBatches < 1 {
		policy.MaxBatches = defaultMaxBatches
	}
	if policy.Operations > 0 && policy.Operations < MinOperationRetention {
		policy.Operations = MinOperationRetention
	}
	return &Retention{pool: pool, policy: policy}
}

// Policy returns the effective policy after the safety floors.
func (r *Retention) Policy() RetentionPolicy { return r.policy }

type retentionTarget struct {
	name  string
	keep  time.Duration
	query string
}

// Every query deletes at most $2 rows older than $1 seconds, locks with SKIP
// LOCKED so a worker holding a row is never blocked or overtaken, and only
// touches terminal rows: dispatched or exhausted (attempts or the two-hour
// usefulness window) notices without a live lease, delivered or dead mail, and
// completed idempotency results. Pending, leased and in-flight rows stay.
func (r *Retention) targets() []retentionTarget {
	notices := func(table string) []retentionTarget {
		return []retentionTarget{
			{table + "_dispatched", r.policy.Notices, `
				WITH doomed AS (
				  SELECT id FROM ` + table + `
				  WHERE status='dispatched' AND dispatched_at<now()-make_interval(secs=>$1)
				  ORDER BY dispatched_at LIMIT $2 FOR UPDATE SKIP LOCKED)
				DELETE FROM ` + table + ` t USING doomed WHERE t.id=doomed.id`},
			{table + "_dead", r.policy.Notices, `
				WITH doomed AS (
				  SELECT id FROM ` + table + `
				  WHERE status='pending' AND created_at<now()-make_interval(secs=>$1)
				    AND (attempts>=5 OR created_at<=now()-interval '2 hours')
				    AND (claimed_until IS NULL OR claimed_until<now())
				  ORDER BY created_at LIMIT $2 FOR UPDATE SKIP LOCKED)
				DELETE FROM ` + table + ` t USING doomed WHERE t.id=doomed.id`},
		}
	}
	targets := append(notices("customer_notices"), notices("delivery_partner_messages")...)
	return append(targets,
		retentionTarget{"mailing_messages", r.policy.Mail, `
			WITH doomed AS (
			  SELECT id FROM mailing_messages
			  WHERE status IN ('delivered','dead') AND created_at<now()-make_interval(secs=>$1)
			  ORDER BY created_at LIMIT $2 FOR UPDATE SKIP LOCKED)
			DELETE FROM mailing_messages t USING doomed WHERE t.id=doomed.id`},
		retentionTarget{"operation_requests", r.policy.Operations, `
			WITH doomed AS (
			  SELECT id FROM operation_requests
			  WHERE completed_at IS NOT NULL AND completed_at<now()-make_interval(secs=>$1)
			  ORDER BY completed_at LIMIT $2 FOR UPDATE SKIP LOCKED)
			DELETE FROM operation_requests t USING doomed WHERE t.id=doomed.id`},
	)
}

// Run deletes eligible rows in short transactions of BatchSize rows, at most
// MaxBatches per target and pass, so a large backlog drains over several
// passes without long locks. It stops at the first database error.
func (r *Retention) Run(ctx context.Context) (RetentionReport, error) {
	report := RetentionReport{}
	for _, target := range r.targets() {
		if target.keep <= 0 {
			continue
		}
		for range r.policy.MaxBatches {
			tag, err := r.pool.Exec(ctx, target.query, target.keep.Seconds(), r.policy.BatchSize)
			if err != nil {
				return report, err
			}
			report[target.name] += tag.RowsAffected()
			if tag.RowsAffected() < int64(r.policy.BatchSize) {
				break
			}
		}
	}
	return report, nil
}
