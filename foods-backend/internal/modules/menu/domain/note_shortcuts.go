package domain

import (
	"strings"
	"time"
	"unicode/utf8"
)

const (
	NoteShortcutScopeAll     = "all"
	NoteShortcutScopeKitchen = "kitchen"
	NoteShortcutScopeBar     = "bar"
)

// NoteShortcutScopeOptions es el catálogo oficial de destinos al que aplica un atajo de nota.
var NoteShortcutScopeOptions = []map[string]string{
	{"value": NoteShortcutScopeAll, "label": "Todos"},
	{"value": NoteShortcutScopeKitchen, "label": "Cocina"},
	{"value": NoteShortcutScopeBar, "label": "Bebidas y barra"},
}

type NoteShortcut struct {
	ID        string    `json:"id"`
	Label     string    `json:"label"`
	Scope     string    `json:"scope"`
	SortOrder int       `json:"sortOrder"`
	Active    bool      `json:"active"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

type NoteShortcutInput struct {
	Label     string `json:"label"`
	Scope     string `json:"scope"`
	SortOrder int    `json:"sortOrder"`
	Active    *bool  `json:"active"`
}

func NormalizeNoteShortcutLabel(raw string) string {
	return strings.Join(strings.Fields(strings.TrimSpace(raw)), " ")
}

func ValidNoteShortcutLabel(label string) bool {
	length := utf8.RuneCountInString(label)
	if length < 2 || length > 40 {
		return false
	}
	return !strings.Contains(label, ",")
}

func NormalizeNoteShortcutScope(raw string) (string, bool) {
	scope := strings.ToLower(strings.TrimSpace(raw))
	if scope == "" {
		return NoteShortcutScopeAll, true
	}
	switch scope {
	case NoteShortcutScopeAll, NoteShortcutScopeKitchen, NoteShortcutScopeBar:
		return scope, true
	default:
		return "", false
	}
}
