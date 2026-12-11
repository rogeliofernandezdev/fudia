package main

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/foods-platform/foods-backend/internal/platform/asyncsignals"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type reservationDeadlines struct {
	db      *pgxpool.Pool
	tasks   *asyncsignals.Tasks
	service reservationSweeper
}
type reservationTick struct {
	ID       string `json:"id"`
	Revision int64  `json:"revision"`
}

func (d *reservationDeadlines) dispatch(ctx context.Context) error {
	// Tasks accepts schedules up to 30 days away. Reconciliation admits distant
	// bookings when they enter the horizon; no timer keeps Cloud Run alive.
	rows, err := d.db.Query(ctx, `SELECT id::text,revision,GREATEST(fire_at,now()) FROM reservation_live_deadlines
   WHERE enqueued_revision IS DISTINCT FROM revision AND fire_at<now()+interval '28 days'
   ORDER BY fire_at,id LIMIT 100`)
	if err != nil {
		return err
	}
	type due struct {
		reservationTick
		At time.Time
	}
	entries := []due{}
	for rows.Next() {
		var e due
		if err := rows.Scan(&e.ID, &e.Revision, &e.At); err != nil {
			rows.Close()
			return err
		}
		entries = append(entries, e)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, e := range entries {
		if err := d.tasks.EnqueueAt(ctx, e.reservationTick, fmt.Sprintf("%s:%d", e.ID, e.Revision), e.At); err != nil {
			return err
		}
	}
	// One acknowledgement batch, conditional on the exact scheduled revision.
	data, err := json.Marshal(entries)
	if err != nil {
		return err
	}
	_, err = d.db.Exec(ctx, `UPDATE reservation_live_deadlines d SET enqueued_revision=done.revision
   FROM jsonb_to_recordset($1::jsonb) AS done(id uuid,revision bigint) WHERE d.id=done.id AND d.revision=done.revision`, data)
	return err
}

func (d *reservationDeadlines) tick(ctx context.Context, in reservationTick) error {
	var organization, location string
	err := d.db.QueryRow(ctx, `SELECT r.organization_id::text,r.location_id::text FROM reservation_live_deadlines d
   JOIN reservations r ON r.id=d.reservation_id
   WHERE d.id::text=$1 AND d.revision=$2 AND d.fire_at<=now()`, in.ID, in.Revision).Scan(&organization, &location)
	if err == pgx.ErrNoRows {
		return nil
	}
	if err != nil {
		return err
	}
	if _, err = d.service.ExpireOverdue(ctx); err != nil {
		return err
	}
	if _, err = d.service.RetainForfeitedDeposits(ctx); err != nil {
		return err
	}
	// Expiration may already have removed the deadline. The harmless duplicate
	// signal is coalesced; rescheduled/cancelled tasks cannot change business state.
	_, err = d.db.Exec(ctx, `WITH removed AS(DELETE FROM reservation_live_deadlines WHERE id::text=$1 AND revision=$2)
   SELECT emit_live_change($3||':'||$4||':reservations')`, in.ID, in.Revision, organization, location)
	return err
}
