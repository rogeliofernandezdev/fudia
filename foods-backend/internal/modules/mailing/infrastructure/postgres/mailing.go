package postgres

import (
	"context"
	"errors"
	"time"

	"github.com/foods-platform/foods-backend/internal/modules/mailing/application"
	"github.com/foods-platform/foods-backend/internal/modules/mailing/domain"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Settings struct{ db *pgxpool.Pool }

func NewSettings(db *pgxpool.Pool) *Settings { return &Settings{db: db} }

func (r *Settings) Active(ctx context.Context, kind string) (bool, error) {
	var active bool
	err := r.db.QueryRow(ctx, `SELECT active FROM mailing_settings WHERE type=$1`, kind).Scan(&active)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	return active, err
}

func (r *Settings) SetActive(ctx context.Context, kind string, active bool) (bool, error) {
	tag, err := r.db.Exec(ctx, `UPDATE mailing_settings SET active=$2, updated_at=now() WHERE type=$1`, kind, active)
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() == 1, nil
}

func (r *Settings) All(ctx context.Context) (map[string]bool, error) {
	rows, err := r.db.Query(ctx, `SELECT type,active FROM mailing_settings`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	stored := map[string]bool{}
	for rows.Next() {
		var kind string
		var active bool
		if err = rows.Scan(&kind, &active); err != nil {
			return nil, err
		}
		stored[kind] = active
	}
	return stored, rows.Err()
}

type Messages struct{ db *pgxpool.Pool }

func NewMessages(db *pgxpool.Pool) *Messages { return &Messages{db: db} }

func (r *Messages) Enqueue(ctx context.Context, kind, recipient, subject, body string) error {
	_, err := r.db.Exec(ctx, `INSERT INTO mailing_messages(type,recipient,subject,body) VALUES($1,$2,$3,$4)`, kind, recipient, subject, body)
	return err
}

// Claim leases due messages atomically; a fallen dispatcher loses its lease
// and the next sweep picks the message up again.
func (r *Messages) Claim(ctx context.Context, limit int, lease time.Duration) ([]domain.ClaimedMessage, error) {
	rows, err := r.db.Query(ctx, `
		UPDATE mailing_messages SET claimed_until=now()+$2::interval, attempts=attempts
		WHERE id IN (
			SELECT id FROM mailing_messages
			WHERE status='pending' AND next_attempt_at<=now() AND (claimed_until IS NULL OR claimed_until<now())
			ORDER BY next_attempt_at, created_at
			LIMIT $1
			FOR UPDATE SKIP LOCKED
		)
		RETURNING id::text,type,recipient,subject,body,attempts
	`, limit, lease.String())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	batch := []domain.ClaimedMessage{}
	for rows.Next() {
		var message domain.ClaimedMessage
		if err = rows.Scan(&message.ID, &message.Type, &message.Recipient, &message.Subject, &message.Body, &message.Attempts); err != nil {
			return nil, err
		}
		batch = append(batch, message)
	}
	return batch, rows.Err()
}

func (r *Messages) MarkDelivered(ctx context.Context, id string) error {
	tag, err := r.db.Exec(ctx, `
		UPDATE mailing_messages SET status='delivered', delivered_at=now(), claimed_until=NULL, last_error=NULL
		WHERE id=$1 AND status='pending'
	`, id)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return pgx.ErrNoRows
	}
	return nil
}

func (r *Messages) MarkFailed(ctx context.Context, id string, attempts int, retryAt time.Time, lastError string, dead bool) error {
	tag, err := r.db.Exec(ctx, `
		UPDATE mailing_messages
		SET attempts=$2, next_attempt_at=$3, last_error=NULLIF($4,''), claimed_until=NULL,
		    status=(CASE WHEN $5 THEN 'dead' ELSE status END)
		WHERE id=$1 AND status='pending'
	`, id, attempts, retryAt, lastError, dead)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return pgx.ErrNoRows
	}
	return nil
}

func (r *Messages) List(ctx context.Context, filter application.MessageFilter) (application.MessagePage, error) {
	where := `WHERE ($1='' OR status=$1) AND ($2='' OR recipient ILIKE '%'||$2||'%' OR subject ILIKE '%'||$2||'%')`
	args := []any{filter.Status, filter.Query, filter.Size, (filter.Page - 1) * filter.Size}
	var total int
	if err := r.db.QueryRow(ctx, `SELECT count(*) FROM mailing_messages `+where, args[:2]...).Scan(&total); err != nil {
		return application.MessagePage{}, err
	}
	rows, err := r.db.Query(ctx, `
		SELECT id::text,type,recipient,subject,status,attempts,last_error,created_at,delivered_at
		FROM mailing_messages `+where+`
		ORDER BY created_at DESC
		LIMIT $3 OFFSET $4
	`, args...)
	if err != nil {
		return application.MessagePage{}, err
	}
	defer rows.Close()
	page := application.MessagePage{Items: []application.MessageView{}, Total: total, Page: filter.Page, PageSize: filter.Size}
	for rows.Next() {
		var item application.MessageView
		if err = rows.Scan(&item.ID, &item.Type, &item.Recipient, &item.Subject, &item.Status, &item.Attempts, &item.LastError, &item.CreatedAt, &item.DeliveredAt); err != nil {
			return application.MessagePage{}, err
		}
		page.Items = append(page.Items, item)
	}
	return page, rows.Err()
}
