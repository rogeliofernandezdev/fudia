package application

import (
	"context"
	"errors"
	"github.com/foods-platform/foods-backend/internal/modules/menu/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
)

var ErrNoteShortcutConflict = errors.New("note shortcut already exists")

const maxNoteShortcutsPerOrg = 60

type NoteShortcutList struct {
	Items        []domain.NoteShortcut `json:"items"`
	ScopeOptions []map[string]string   `json:"scopeOptions"`
}

type NoteShortcutsRepository interface {
	ListNoteShortcuts(ctx context.Context, s scope, activeOnly bool) ([]domain.NoteShortcut, error)
	CountNoteShortcuts(ctx context.Context, s scope) (int, error)
	CreateNoteShortcut(ctx context.Context, s scope, label, scopeKind string, sortOrder int) (domain.NoteShortcut, error)
	UpdateNoteShortcut(ctx context.Context, s scope, id, label, scopeKind string, sortOrder int, active *bool) (domain.NoteShortcut, error)
	DeleteNoteShortcut(ctx context.Context, s scope, id string) error
}

func (a *Catalog) noteShortcutsRepo() (NoteShortcutsRepository, error) {
	repo, ok := a.repo.(NoteShortcutsRepository)
	if !ok {
		return nil, menuFailure(apperror.Unavailable, "note_shortcuts_unavailable", "Los atajos de nota no están disponibles.")
	}
	return repo, nil
}

func (a *Catalog) NoteShortcuts(ctx context.Context, s scope, activeOnly bool) (NoteShortcutList, error) {
	repo, err := a.noteShortcutsRepo()
	if err != nil {
		return NoteShortcutList{}, err
	}
	items, err := repo.ListNoteShortcuts(ctx, s, activeOnly)
	if err != nil {
		return NoteShortcutList{}, menuFailure(apperror.Unavailable, "note_shortcuts_unavailable", "No pudimos cargar los atajos de nota.")
	}
	if items == nil {
		items = []domain.NoteShortcut{}
	}
	return NoteShortcutList{
		Items:        items,
		ScopeOptions: domain.NoteShortcutScopeOptions,
	}, nil
}

func (a *Catalog) CreateNoteShortcut(ctx context.Context, s scope, in domain.NoteShortcutInput) (domain.NoteShortcut, error) {
	repo, err := a.noteShortcutsRepo()
	if err != nil {
		return domain.NoteShortcut{}, err
	}
	label := domain.NormalizeNoteShortcutLabel(in.Label)
	if !domain.ValidNoteShortcutLabel(label) {
		return domain.NoteShortcut{}, menuFailure(apperror.Invalid, "invalid_note_shortcut", "El atajo debe tener entre 2 y 40 caracteres y no incluir comas.")
	}
	scopeKind, ok := domain.NormalizeNoteShortcutScope(in.Scope)
	if !ok {
		return domain.NoteShortcut{}, menuFailure(apperror.Invalid, "invalid_note_shortcut_scope", "Selecciona un destino válido para el atajo.")
	}
	if in.SortOrder < 0 {
		in.SortOrder = 0
	}
	count, err := repo.CountNoteShortcuts(ctx, s)
	if err != nil {
		return domain.NoteShortcut{}, menuFailure(apperror.Unavailable, "note_shortcuts_unavailable", "No pudimos validar los atajos registrados.")
	}
	if count >= maxNoteShortcutsPerOrg {
		return domain.NoteShortcut{}, menuFailure(apperror.Conflict, "note_shortcut_limit", "Alcanzaste el máximo de 60 atajos por empresa. Edita o elimina alguno para agregar otro.")
	}
	out, err := repo.CreateNoteShortcut(ctx, s, label, scopeKind, in.SortOrder)
	if errors.Is(err, ErrNoteShortcutConflict) {
		return out, menuFailure(apperror.Conflict, "note_shortcut_conflict", "Ya existe un atajo con ese texto.")
	}
	if err != nil {
		return out, menuFailure(apperror.Unavailable, "note_shortcuts_unavailable", "No pudimos guardar el atajo.")
	}
	_ = a.audit.Record(ctx, s, "note_shortcut.created", "note_shortcut", out.ID)
	return out, nil
}

func (a *Catalog) UpdateNoteShortcut(ctx context.Context, s scope, id string, in domain.NoteShortcutInput) (domain.NoteShortcut, error) {
	repo, err := a.noteShortcutsRepo()
	if err != nil {
		return domain.NoteShortcut{}, err
	}
	if id == "" {
		return domain.NoteShortcut{}, menuFailure(apperror.NotFound, "note_shortcut_not_found", "El atajo no existe.")
	}
	label := domain.NormalizeNoteShortcutLabel(in.Label)
	if !domain.ValidNoteShortcutLabel(label) {
		return domain.NoteShortcut{}, menuFailure(apperror.Invalid, "invalid_note_shortcut", "El atajo debe tener entre 2 y 40 caracteres y no incluir comas.")
	}
	scopeKind, ok := domain.NormalizeNoteShortcutScope(in.Scope)
	if !ok {
		return domain.NoteShortcut{}, menuFailure(apperror.Invalid, "invalid_note_shortcut_scope", "Selecciona un destino válido para el atajo.")
	}
	if in.SortOrder < 0 {
		in.SortOrder = 0
	}
	out, err := repo.UpdateNoteShortcut(ctx, s, id, label, scopeKind, in.SortOrder, in.Active)
	if errors.Is(err, ErrNotFound) {
		return out, menuFailure(apperror.NotFound, "note_shortcut_not_found", "El atajo no existe.")
	}
	if errors.Is(err, ErrNoteShortcutConflict) {
		return out, menuFailure(apperror.Conflict, "note_shortcut_conflict", "Ya existe un atajo con ese texto.")
	}
	if err != nil {
		return out, menuFailure(apperror.Unavailable, "note_shortcuts_unavailable", "No pudimos actualizar el atajo.")
	}
	_ = a.audit.Record(ctx, s, "note_shortcut.updated", "note_shortcut", out.ID)
	return out, nil
}

func (a *Catalog) DeleteNoteShortcut(ctx context.Context, s scope, id string) error {
	repo, err := a.noteShortcutsRepo()
	if err != nil {
		return err
	}
	if id == "" {
		return menuFailure(apperror.NotFound, "note_shortcut_not_found", "El atajo no existe.")
	}
	err = repo.DeleteNoteShortcut(ctx, s, id)
	if errors.Is(err, ErrNotFound) {
		return menuFailure(apperror.NotFound, "note_shortcut_not_found", "El atajo no existe.")
	}
	if err != nil {
		return menuFailure(apperror.Unavailable, "note_shortcuts_unavailable", "No pudimos eliminar el atajo.")
	}
	_ = a.audit.Record(ctx, s, "note_shortcut.deleted", "note_shortcut", id)
	return nil
}
