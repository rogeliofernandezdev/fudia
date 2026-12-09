package http

import (
	"encoding/json"
	"github.com/foods-platform/foods-backend/internal/modules/billing/application"
	"net/http"
)

type Personnel struct{ service *application.Personnel }

func NewPersonnel(s *application.Personnel) *Personnel { return &Personnel{s} }
func (h *Personnel) Workspace(w http.ResponseWriter, r *http.Request) {
	out, err := h.service.Workspace(r.Context(), billingScope(r))
	billingResponse(w, 200, out, err)
}
func (h *Personnel) Pay(w http.ResponseWriter, r *http.Request) {
	var in application.PersonnelInput
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		billingResponse(w, 400, nil, nil)
		return
	}
	out, err := h.service.Pay(r.Context(), billingScope(r), r.PathValue("id"), in)
	billingResponse(w, 200, out, err)
}
func (h *Personnel) Decide(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Decision string `json:"decision"`
		Reason   string `json:"reason"`
	}
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		billingResponse(w, 400, nil, nil)
		return
	}
	err := h.service.Decide(r.Context(), billingScope(r), r.PathValue("id"), in.Decision, in.Reason)
	billingResponse(w, 204, nil, err)
}
