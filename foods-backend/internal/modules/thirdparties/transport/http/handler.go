package http

import (
	"encoding/json"
	"net/http"

	"github.com/foods-platform/foods-backend/internal/modules/thirdparties/application"
	"github.com/foods-platform/foods-backend/internal/modules/thirdparties/domain"
	shared "github.com/foods-platform/foods-backend/internal/platform/httpapi"
)

type Handler struct{ service *application.Service }

func New(service *application.Service) *Handler { return &Handler{service: service} }

func respond(w http.ResponseWriter, out any, err error) {
	if err != nil {
		shared.WriteError(w, err)
		return
	}
	shared.WriteJSON(w, http.StatusOK, out)
}

func decode(w http.ResponseWriter, r *http.Request, out any) bool {
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	if d.Decode(out) != nil {
		shared.Fail(w, 400, "invalid_third_party", "Revisa los datos de la empresa externa.")
		return false
	}
	return true
}

func (h *Handler) list(w http.ResponseWriter, r *http.Request, view string) {
	s, ok := shared.Scope(w, r)
	if !ok {
		return
	}
	q := r.URL.Query()
	page, size := shared.PageParams(r)
	f := domain.Filter{Query: q.Get("q"), Status: q.Get("status"), Types: q["typeId"], Page: page, Size: size, IncludeOptions: q.Get("options") == "true"}
	if q.Has("documentNumber") {
		f.Document = &domain.Document{Country: q.Get("country"), Type: q.Get("documentType"), Number: q.Get("documentNumber")}
	} else if view == application.AdminView && q.Has("documentPrefix") {
		f.Document = &domain.Document{Number: q.Get("documentPrefix")}
		f.DocumentPrefix = true
	}
	out, err := h.service.List(r.Context(), s, view, f)
	respond(w, out, err)
}

func (h *Handler) List(w http.ResponseWriter, r *http.Request) { h.list(w, r, application.AdminView) }
func (h *Handler) Beneficiaries(w http.ResponseWriter, r *http.Request) {
	h.list(w, r, application.BenefitsView)
}
func (h *Handler) SupplierLookup(w http.ResponseWriter, r *http.Request) {
	h.list(w, r, application.PurchasingView)
}

func (h *Handler) Detail(w http.ResponseWriter, r *http.Request) {
	s, ok := shared.Scope(w, r)
	if !ok {
		return
	}
	out, err := h.service.Detail(r.Context(), s, r.PathValue("id"))
	respond(w, out, err)
}

func (h *Handler) Save(w http.ResponseWriter, r *http.Request) {
	s, ok := shared.Scope(w, r)
	var in domain.CompanyInput
	if !ok || !decode(w, r, &in) {
		return
	}
	out, err := h.service.Save(r.Context(), s, r.PathValue("id"), in)
	respond(w, out, err)
}

func (h *Handler) Status(w http.ResponseWriter, r *http.Request) {
	s, ok := shared.Scope(w, r)
	var in domain.StatusInput
	if !ok || !decode(w, r, &in) {
		return
	}
	out, err := h.service.Status(r.Context(), s, r.PathValue("id"), in)
	respond(w, out, err)
}

func (h *Handler) Classifications(w http.ResponseWriter, r *http.Request) {
	s, ok := shared.Scope(w, r)
	if !ok {
		return
	}
	out, err := h.service.Classifications(r.Context(), s)
	respond(w, out, err)
}

func (h *Handler) SaveClassification(w http.ResponseWriter, r *http.Request) {
	s, ok := shared.Scope(w, r)
	var in domain.ClassificationInput
	if !ok || !decode(w, r, &in) {
		return
	}
	out, err := h.service.SaveClassification(r.Context(), s, r.PathValue("id"), in)
	respond(w, out, err)
}
