package postgres

import (
	"context"
	"errors"
	"github.com/foods-platform/foods-backend/internal/modules/menu/application"
	"github.com/foods-platform/foods-backend/internal/modules/menu/domain"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

func (r *Catalog) ListNoteShortcuts(ctx context.Context, s scope, activeOnly bool) ([]domain.NoteShortcut, error) {
	rows, err := r.db(ctx).Query(ctx, `
		SELECT id, label, scope, sort_order, active, created_at, updated_at
		FROM note_shortcuts
		WHERE organization_id=$1 AND (NOT $2 OR active)
		ORDER BY sort_order ASC, normalized_label ASC`, s.OrganizationID, activeOnly)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []domain.NoteShortcut{}
	for rows.Next() {
		var item domain.NoteShortcut
		if err = rows.Scan(&item.ID, &item.Label, &item.Scope, &item.SortOrder, &item.Active, &item.CreatedAt, &item.UpdatedAt); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *Catalog) CountNoteShortcuts(ctx context.Context, s scope) (int, error) {
	var total int
	err := r.db(ctx).QueryRow(ctx, `SELECT count(*) FROM note_shortcuts WHERE organization_id=$1`, s.OrganizationID).Scan(&total)
	return total, err
}

func (r *Catalog) CreateNoteShortcut(ctx context.Context, s scope, label, scopeKind string, sortOrder int) (domain.NoteShortcut, error) {
	var out domain.NoteShortcut
	err := r.db(ctx).QueryRow(ctx, `
		INSERT INTO note_shortcuts(organization_id, label, scope, sort_order)
		VALUES($1, $2, $3, $4)
		RETURNING id, label, scope, sort_order, active, created_at, updated_at`,
		s.OrganizationID, label, scopeKind, sortOrder,
	).Scan(&out.ID, &out.Label, &out.Scope, &out.SortOrder, &out.Active, &out.CreatedAt, &out.UpdatedAt)
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		return out, application.ErrNoteShortcutConflict
	}
	return out, err
}

func (r *Catalog) UpdateNoteShortcut(ctx context.Context, s scope, id, label, scopeKind string, sortOrder int, active *bool) (domain.NoteShortcut, error) {
	var out domain.NoteShortcut
	err := r.db(ctx).QueryRow(ctx, `
		UPDATE note_shortcuts
		SET label=$3,
		    scope=$4,
		    sort_order=$5,
		    active=COALESCE($6, active),
		    updated_at=now()
		WHERE organization_id=$1 AND id=$2
		RETURNING id, label, scope, sort_order, active, created_at, updated_at`,
		s.OrganizationID, id, label, scopeKind, sortOrder, active,
	).Scan(&out.ID, &out.Label, &out.Scope, &out.SortOrder, &out.Active, &out.CreatedAt, &out.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return out, application.ErrNotFound
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		return out, application.ErrNoteShortcutConflict
	}
	if errors.As(err, &pgErr) && pgErr.Code == "22P02" {
		return out, application.ErrNotFound
	}
	return out, err
}

func (r *Catalog) DeleteNoteShortcut(ctx context.Context, s scope, id string) error {
	tag, err := r.db(ctx).Exec(ctx, `DELETE FROM note_shortcuts WHERE organization_id=$1 AND id=$2`, s.OrganizationID, id)
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "22P02" {
		return application.ErrNotFound
	}
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return application.ErrNotFound
	}
	return nil
}
