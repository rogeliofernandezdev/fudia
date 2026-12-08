package application

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"
	"unicode"

	"github.com/foods-platform/foods-backend/internal/modules/menu/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"golang.org/x/text/transform"
	"golang.org/x/text/unicode/norm"
)

func hasErrCode(err error, code string) bool {
	var appErr *apperror.Error
	return errors.As(err, &appErr) && appErr.Code == code
}

type fakeNoteShortcutsRepo struct {
	CatalogRepository
	items []domain.NoteShortcut
}

func foldLabel(s string) string {
	t := transform.Chain(norm.NFD, transform.RemoveFunc(func(r rune) bool { return unicode.Is(unicode.Mn, r) }), norm.NFC)
	out, _, _ := transform.String(t, strings.ToLower(strings.TrimSpace(s)))
	return strings.Join(strings.Fields(out), " ")
}

func (f *fakeNoteShortcutsRepo) ListNoteShortcuts(_ context.Context, _ scope, activeOnly bool) ([]domain.NoteShortcut, error) {
	out := []domain.NoteShortcut{}
	for _, it := range f.items {
		if activeOnly && !it.Active {
			continue
		}
		out = append(out, it)
	}
	return out, nil
}

func (f *fakeNoteShortcutsRepo) CountNoteShortcuts(_ context.Context, _ scope) (int, error) {
	return len(f.items), nil
}

func (f *fakeNoteShortcutsRepo) CreateNoteShortcut(_ context.Context, _ scope, label, scopeKind string, sortOrder int) (domain.NoteShortcut, error) {
	key := foldLabel(label)
	for _, it := range f.items {
		if foldLabel(it.Label) == key {
			return domain.NoteShortcut{}, ErrNoteShortcutConflict
		}
	}
	now := time.Now()
	created := domain.NoteShortcut{
		ID:        "ns-" + key,
		Label:     label,
		Scope:     scopeKind,
		SortOrder: sortOrder,
		Active:    true,
		CreatedAt: now,
		UpdatedAt: now,
	}
	f.items = append(f.items, created)
	return created, nil
}

func (f *fakeNoteShortcutsRepo) UpdateNoteShortcut(_ context.Context, _ scope, id, label, scopeKind string, sortOrder int, active *bool) (domain.NoteShortcut, error) {
	key := foldLabel(label)
	idx := -1
	for i, it := range f.items {
		if it.ID == id {
			idx = i
		} else if foldLabel(it.Label) == key {
			return domain.NoteShortcut{}, ErrNoteShortcutConflict
		}
	}
	if idx < 0 {
		return domain.NoteShortcut{}, ErrNotFound
	}
	f.items[idx].Label = label
	f.items[idx].Scope = scopeKind
	f.items[idx].SortOrder = sortOrder
	if active != nil {
		f.items[idx].Active = *active
	}
	return f.items[idx], nil
}

func (f *fakeNoteShortcutsRepo) DeleteNoteShortcut(_ context.Context, _ scope, id string) error {
	for i, it := range f.items {
		if it.ID == id {
			f.items = append(f.items[:i], f.items[i+1:]...)
			return nil
		}
	}
	return ErrNotFound
}

type noopMenuAudit struct{}

func (noopMenuAudit) Record(context.Context, requestscope.Scope, string, string, string) error {
	return nil
}

func TestNoteShortcutsLifecycle(t *testing.T) {
	repo := &fakeNoteShortcutsRepo{}
	svc := NewCatalog(repo, nil, noopMenuAudit{}, nil)
	s := requestscope.Scope{OrganizationID: "org-1", LocationID: "loc-1", UserID: "usr-1"}
	ctx := context.Background()

	// Create valid shortcut with extra whitespace
	created, err := svc.CreateNoteShortcut(ctx, s, domain.NoteShortcutInput{Label: "  Sin   ají ", Scope: "kitchen", SortOrder: 1})
	if err != nil {
		t.Fatalf("create failed: %v", err)
	}
	if created.Label != "Sin ají" || created.Scope != "kitchen" || !created.Active {
		t.Fatalf("unexpected created shortcut: %+v", created)
	}

	// Duplicate without accent or different case must return Conflict
	_, err = svc.CreateNoteShortcut(ctx, s, domain.NoteShortcutInput{Label: "sin aji", Scope: "all"})
	if !hasErrCode(err, "note_shortcut_conflict") {
		t.Fatalf("expected conflict error, got %v", err)
	}

	// Commas or too short labels are rejected
	_, err = svc.CreateNoteShortcut(ctx, s, domain.NoteShortcutInput{Label: "Sin ají, sal", Scope: "all"})
	if !hasErrCode(err, "invalid_note_shortcut") {
		t.Fatalf("expected invalid error for comma, got %v", err)
	}

	// Update active=false & scope=bar
	inactive := false
	updated, err := svc.UpdateNoteShortcut(ctx, s, created.ID, domain.NoteShortcutInput{Label: "Sin hielo", Scope: "bar", SortOrder: 2, Active: &inactive})
	if err != nil {
		t.Fatalf("update failed: %v", err)
	}
	if updated.Label != "Sin hielo" || updated.Scope != "bar" || updated.Active {
		t.Fatalf("unexpected updated shortcut: %+v", updated)
	}

	// List activeOnly excludes inactive
	activeList, err := svc.NoteShortcuts(ctx, s, true)
	if err != nil || len(activeList.Items) != 0 || len(activeList.ScopeOptions) != 3 {
		t.Fatalf("unexpected active list: %+v, err=%v", activeList, err)
	}

	// Delete removes shortcut
	if err = svc.DeleteNoteShortcut(ctx, s, created.ID); err != nil {
		t.Fatalf("delete failed: %v", err)
	}
	if err = svc.DeleteNoteShortcut(ctx, s, created.ID); !hasErrCode(err, "note_shortcut_not_found") {
		t.Fatalf("expected not found on second delete, got %v", err)
	}
}
