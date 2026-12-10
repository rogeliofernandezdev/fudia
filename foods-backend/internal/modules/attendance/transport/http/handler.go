package http

import (
	"encoding/json"
	"github.com/foods-platform/foods-backend/internal/modules/attendance/application"
	"github.com/foods-platform/foods-backend/internal/modules/attendance/domain"
	shared "github.com/foods-platform/foods-backend/internal/platform/httpapi"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"net/http"
	"strconv"
)

type Handler struct{ service *application.Service }

func New(s *application.Service) *Handler      { return &Handler{s} }
func scope(r *http.Request) requestscope.Scope { s, _ := requestscope.From(r.Context()); return s }
func response(w http.ResponseWriter, status int, out any, err error) {
	if err != nil {
		shared.WriteError(w, application.StorageError(err))
		return
	}
	if status == 204 {
		w.WriteHeader(status)
		return
	}
	shared.WriteJSON(w, status, out)
}
func decode(w http.ResponseWriter, r *http.Request, out any) bool {
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
	d.DisallowUnknownFields()
	if d.Decode(out) != nil {
		shared.Fail(w, 400, "invalid_attendance", "Revisa los datos enviados.")
		return false
	}
	return true
}
func (h *Handler) Workspace(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	out, err := h.service.Workspace(r.Context(), scope(r), application.Filter{
		From:       q.Get("from"),
		To:         q.Get("to"),
		View:       q.Get("view"),
		EmployeeID: q.Get("employeeId"),
	})
	response(w, 200, out, err)
}
func (h *Handler) Schedules(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	page, size := shared.PageParams(r)
	if q.Get("pageSize") == "" {
		size = 10
	}
	out, err := h.service.Schedules(r.Context(), scope(r), application.ScheduleFilter{
		Query: q.Get("q"),
		Page:  page,
		Size:  size,
		From:  q.Get("from"),
		To:    q.Get("to"),
	})
	response(w, 200, out, err)
}
func (h *Handler) Employee(w http.ResponseWriter, r *http.Request) {
	var in domain.Employee
	if !decode(w, r, &in) {
		return
	}
	id, err := h.service.Employee(r.Context(), scope(r), r.PathValue("id"), in)
	response(w, 200, map[string]string{"id": id}, err)
}
func (h *Handler) Policy(w http.ResponseWriter, r *http.Request) {
	var in domain.PolicyVersion
	if !decode(w, r, &in) {
		return
	}
	response(w, 204, nil, h.service.Policy(r.Context(), scope(r), in))
}
func (h *Handler) Schedule(w http.ResponseWriter, r *http.Request) {
	var in application.ScheduleInput
	if !decode(w, r, &in) {
		return
	}
	response(w, 204, nil, h.service.Schedule(r.Context(), scope(r), in, r.Header.Get("Idempotency-Key")))
}
func (h *Handler) Mark(w http.ResponseWriter, r *http.Request) {
	var in application.MarkInput
	if !decode(w, r, &in) {
		return
	}
	out, err := h.service.Mark(r.Context(), scope(r), r.PathValue("id"), in)
	response(w, 200, out, err)
}
func (h *Handler) Review(w http.ResponseWriter, r *http.Request) {
	var in application.ReviewInput
	if !decode(w, r, &in) {
		return
	}
	response(w, 204, nil, h.service.Review(r.Context(), scope(r), r.PathValue("id"), in))
}
func (h *Handler) Settle(w http.ResponseWriter, r *http.Request) {
	var in application.SettlementInput
	if !decode(w, r, &in) {
		return
	}
	response(w, 204, nil, h.service.Settle(r.Context(), scope(r), in))
}
func (h *Handler) Holidays(w http.ResponseWriter, r *http.Request) {
	if r.Method == "GET" {
		year, _ := strconv.Atoi(r.URL.Query().Get("year"))
		out, err := h.service.HolidayCalendar(r.Context(), scope(r), year)
		response(w, 200, map[string]any{"items": out}, err)
		return
	}
	var in application.HolidayImport
	if !decode(w, r, &in) {
		return
	}
	response(w, 204, nil, h.service.Holidays(r.Context(), scope(r), in))
}
func (h *Handler) HolidayMark(w http.ResponseWriter, r *http.Request) {
	var in application.MarkInput
	if !decode(w, r, &in) {
		return
	}
	out, err := h.service.HolidayMark(r.Context(), scope(r), in)
	response(w, 200, out, err)
}
