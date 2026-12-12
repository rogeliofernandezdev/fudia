package main

import (
	"context"
	"errors"
	"os"
	"sync"
	"time"

	"github.com/foods-platform/foods-backend/internal/platform/database"
	"github.com/foods-platform/foods-backend/internal/platform/maintenance"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Scheduler supplies request CPU for the same bounded, idempotent services that
// previously depended on timers running while Cloud Run was idle.
func scheduledMaintenance(db *pgxpool.Pool, delivery deliverySweeper, reservations reservationSweeper, pay payPairingSweeper, mail mailingMaintenance) (func(context.Context) error, func(context.Context) error) {
	var fastMu, slowMu sync.Mutex
	fast := func(ctx context.Context) error {
		if !fastMu.TryLock() {
			return nil
		}
		defer fastMu.Unlock()
		run := func(f func(context.Context) error) error {
			job, cancel := context.WithTimeout(ctx, 30*time.Second)
			defer cancel()
			return f(job)
		}
		return errors.Join(
			run(delivery.Sweep),
			run(func(c context.Context) error { _, err := reservations.ExpireOverdue(c); return err }),
			run(func(c context.Context) error { _, err := reservations.RetainForfeitedDeposits(c); return err }),
			run(mail.service.Dispatch), run(mail.alerts.Evaluate),
		)
	}
	slow := func(ctx context.Context) error {
		if !slowMu.TryLock() {
			return nil
		}
		defer slowMu.Unlock()
		_, payErr := pay.Sweep(ctx, time.Now())
		limitErr := database.NewRateLimits(db).Purge(ctx)
		_, retentionErr := maintenance.NewRetention(db, maintenance.RetentionFromEnv(os.Getenv)).Run(ctx)
		_, liveErr := db.Exec(ctx, `WITH expired_links AS (DELETE FROM platform_whatsapp_link_states WHERE expires_at<now()) DELETE FROM live_read_models WHERE expires_at<now()-interval '1 hour'`)
		return errors.Join(payErr, limitErr, retentionErr, liveErr)
	}
	return fast, slow
}
