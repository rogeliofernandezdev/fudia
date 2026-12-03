package http

import (
	"github.com/foods-platform/foods-backend/internal/modules/reporting/application"
	shared "github.com/foods-platform/foods-backend/internal/platform/httpapi"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"net/http"
)

type Handler struct{ service, reports *application.Service }

func New(service *application.Service) *Handler { return &Handler{service: service, reports: service} }

// WithReportService binds historical reports to their own read pool and snapshot.
func (h *Handler) WithReportService(service *application.Service) *Handler {
	h.reports = service
	return h
}
func (h *Handler) Dashboard(w http.ResponseWriter, r *http.Request) {
	s, _ := requestscope.From(r.Context())
	out, err := h.service.Dashboard(r.Context(), s, r.URL.Query().Get("period"))
	if err != nil {
		shared.WriteError(w, err)
		return
	}
	shared.WriteJSON(w, 200, out)
}

func (h *Handler) Report(w http.ResponseWriter, r *http.Request) {
	s, _ := requestscope.From(r.Context())
	q := r.URL.Query()
	out, err := h.reports.Report(r.Context(), s, r.PathValue("reportKey"), q.Get("from"), q.Get("to"), q.Get("channel"))
	if err != nil {
		shared.WriteError(w, err)
		return
	}
	shared.WriteJSON(w, 200, out)
}
