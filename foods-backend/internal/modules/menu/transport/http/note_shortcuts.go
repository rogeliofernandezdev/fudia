package http

import (
	"encoding/json"
	"github.com/foods-platform/foods-backend/internal/modules/menu/domain"
	shared "github.com/foods-platform/foods-backend/internal/platform/httpapi"
	"net/http"
)

func (h *Catalog) ListNoteShortcuts(w http.ResponseWriter, r *http.Request) {
	activeOnly := r.URL.Query().Get("activeOnly") == "true"
	out, err := h.service.NoteShortcuts(r.Context(), menuScope(r), activeOnly)
	respond(w, 200, out, err)
}

func (h *Catalog) CreateNoteShortcut(w http.ResponseWriter, r *http.Request) {
	var in domain.NoteShortcutInput
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		shared.Fail(w, 400, "invalid_note_shortcut", "El atajo debe tener entre 2 y 40 caracteres y no incluir comas.")
		return
	}
	out, err := h.service.CreateNoteShortcut(r.Context(), menuScope(r), in)
	respond(w, 201, out, err)
}

func (h *Catalog) UpdateNoteShortcut(w http.ResponseWriter, r *http.Request) {
	var in domain.NoteShortcutInput
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		shared.Fail(w, 400, "invalid_note_shortcut", "El atajo debe tener entre 2 y 40 caracteres y no incluir comas.")
		return
	}
	out, err := h.service.UpdateNoteShortcut(r.Context(), menuScope(r), r.PathValue("id"), in)
	respond(w, 200, out, err)
}

func (h *Catalog) DeleteNoteShortcut(w http.ResponseWriter, r *http.Request) {
	err := h.service.DeleteNoteShortcut(r.Context(), menuScope(r), r.PathValue("id"))
	respond(w, 204, nil, err)
}
