package http

import (
	"encoding/json"
	"net/http"

	"github.com/foods-platform/foods-backend/internal/modules/mailing/application"
	shared "github.com/foods-platform/foods-backend/internal/platform/httpapi"
)

type Handler struct{ service *application.Service }

func New(service *application.Service) *Handler { return &Handler{service: service} }

func respond(w http.ResponseWriter, status int, out any, err error) {
	if err != nil {
		shared.WriteError(w, err)
		return
	}
	shared.WriteJSON(w, status, out)
}

// Settings lists the catalog with switches and the effective transport state.
func (h *Handler) Settings(w http.ResponseWriter, r *http.Request) {
	out, err := h.service.Settings(r.Context())
	respond(w, 200, out, err)
}

// SetActive toggles one cataloged email type.
func (h *Handler) SetActive(w http.ResponseWriter, r *http.Request) {
	var in struct{ Active bool }
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		shared.Fail(w, 400, "invalid_mailing_setting", "Envía el estado del tipo de correo.")
		return
	}
	if err := h.service.SetActive(r.Context(), r.PathValue("type"), in.Active); err != nil {
		shared.WriteError(w, err)
		return
	}
	out, err := h.service.Settings(r.Context())
	respond(w, 200, out, err)
}

// Messages pages the outbox so platform staff can verify delivery.
func (h *Handler) Messages(w http.ResponseWriter, r *http.Request) {
	page, size := shared.PageParams(r)
	q := r.URL.Query()
	out, err := h.service.Messages(r.Context(), application.MessageFilter{Status: q.Get("status"), Query: q.Get("q"), Page: page, Size: size})
	respond(w, 200, out, err)
}
