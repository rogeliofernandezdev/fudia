package main

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"os"
	"strconv"
	"strings"
	"time"

	mailingapp "github.com/foods-platform/foods-backend/internal/modules/mailing/application"
	reportapp "github.com/foods-platform/foods-backend/internal/modules/reporting/application"
	"github.com/foods-platform/foods-backend/internal/platform/observability"
	"github.com/foods-platform/foods-backend/internal/platform/secretbox"
	"github.com/jackc/pgx/v5/pgxpool"
)

// mailingMaster is the environment kill-switch: it overrides every DB switch
// and keeps the platform silent until the transport is deliberately enabled.
func mailingMaster() bool {
	return strings.EqualFold(strings.TrimSpace(os.Getenv("MAILING_ENABLED")), "true")
}

func mailingAppLink() string { return strings.TrimSpace(os.Getenv("MAILING_APP_URL")) }

func mailingPasswordLinkKeys() *secretbox.Keyring {
	keys, err := secretbox.FromEnv("MAILING_LINK")
	if err != nil && mailingMaster() {
		slog.Warn("mailing_password_links_unconfigured", "reason", err.Error())
	}
	return keys
}

// mailingOpsRecipients resolves the operational staff addresses from
// configuration; they never come from callers or the database.
func mailingOpsRecipients() []string {
	raw := strings.TrimSpace(os.Getenv("MAILING_OPS_RECIPIENTS"))
	if raw == "" {
		return nil
	}
	recipients := []string{}
	for _, value := range strings.Split(raw, ",") {
		if address := strings.TrimSpace(strings.ToLower(value)); address != "" {
			recipients = append(recipients, address)
		}
	}
	return recipients
}

// operationalConditions adapts the reporting operational metrics into the
// mailing alert snapshot. Only database-backed conditions live here; HTTP
// error rate and latency rules remain for a future collector.
type operationalConditions struct {
	db      *pgxpool.Pool
	reports *reportapp.OperationalReports
}

func (c operationalConditions) Snapshot(ctx context.Context) (mailingapp.ConditionsSnapshot, error) {
	values, err := c.reports.Metrics(ctx)
	if err != nil {
		return mailingapp.ConditionsSnapshot{}, err
	}
	snapshot := mailingapp.ConditionsSnapshot{}
	for _, metric := range values {
		switch metric.Name {
		case "fudia_live_projection_oldest_age_seconds":
			if metric.Value > snapshot.LiveProjectionOldestAgeSeconds {
				snapshot.LiveProjectionOldestAgeSeconds = metric.Value
			}
		case "fudia_async_signal_stalled_count":
			snapshot.LiveSignalStalled += int(metric.Value)
		case "fudia_async_signal_oldest_age_seconds":
			if metric.Value > snapshot.LiveSignalOldestAgeSeconds {
				snapshot.LiveSignalOldestAgeSeconds = metric.Value
			}
		case "fudia_outbox_dead_count":
			snapshot.OutboxDead += int(metric.Value)
			if metric.Queue == "fiscal" {
				snapshot.FiscalDead += int(metric.Value)
			}
		case "fudia_outbox_oldest_age_seconds":
			if metric.Value > snapshot.OutboxOldestAgeSeconds {
				snapshot.OutboxOldestAgeSeconds = metric.Value
			}
			if metric.Queue == "fiscal" && metric.Value > snapshot.FiscalOldestAgeSeconds {
				snapshot.FiscalOldestAgeSeconds = metric.Value
			}
		}
	}
	stats := c.db.Stat()
	snapshot.PoolAcquired, snapshot.PoolMax = int(stats.AcquiredConns()), int(stats.MaxConns())
	return snapshot, nil
}

// mailingMaintenance groups the outbox dispatch and the alert evaluator.
type mailingMaintenance struct {
	service *mailingapp.Service
	alerts  *mailingapp.Alerts
}

const (
	mailingDispatchInterval = 20 * time.Second
	mailingAlertDefaultMins = 5
)

func mailingAlertInterval() time.Duration {
	minutes := mailingAlertDefaultMins
	if raw := strings.TrimSpace(os.Getenv("MAILING_ALERT_MINUTES")); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil && parsed > 0 {
			minutes = parsed
		}
	}
	return time.Duration(minutes) * time.Minute
}

// sweepMailing delivers the due outbox; each pass claims a bounded batch so a
// fallen dispatcher loses its lease and the next pass resumes the messages.
func sweepMailing(ctx context.Context, logger *slog.Logger, service *mailingapp.Service) {
	ticker := time.NewTicker(mailingDispatchInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			passCtx, end := observability.StartJob(ctx, "mailing_dispatch", "")
			alertCtx, cancel := context.WithTimeout(passCtx, 2*time.Minute)
			err := service.Dispatch(alertCtx)
			cancel()
			end(err)
			if err != nil && ctx.Err() == nil {
				logger.WarnContext(passCtx, "mailing_dispatch_failed", observability.ErrorAttrs(err)...)
			}
		}
	}
}

// evaluateMailingAlerts checks the operational conditions on a slower cadence.
// The first pass runs at startup so a missing configuration is reported right
// away; the state persisted in PostgreSQL keeps replicas from repeating alerts.
func evaluateMailingAlerts(ctx context.Context, logger *slog.Logger, alerts *mailingapp.Alerts) {
	interval := mailingAlertInterval()
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	evaluate := func() {
		alertCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
		defer cancel()
		if err := alerts.Evaluate(alertCtx); err != nil && ctx.Err() == nil {
			logger.Warn("mailing_alerts_failed", observability.ErrorAttrs(err)...)
		}
	}
	evaluate()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			passCtx, end := observability.StartJob(ctx, "mailing_alerts", "")
			alertCtx, cancel := context.WithTimeout(passCtx, 30*time.Second)
			err := alerts.Evaluate(alertCtx)
			cancel()
			end(err)
			if err != nil && ctx.Err() == nil {
				logger.WarnContext(passCtx, "mailing_alerts_failed", observability.ErrorAttrs(err)...)
			}
		}
	}
}

// mailingAlertMetrics exposes fudia_mailing_alerts_unconfigured: 1 while the
// kill-switch, the transport or the recipients keep alerts from reaching anyone.
func mailingAlertMetrics(alerts *mailingapp.Alerts) func(io.Writer) {
	return func(w io.Writer) {
		value := 0
		if alerts.Unconfigured() {
			value = 1
		}
		fmt.Fprintf(w, "fudia_mailing_alerts_unconfigured %d\n", value)
	}
}
