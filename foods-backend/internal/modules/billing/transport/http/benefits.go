package http

import (
	"encoding/json"
	"github.com/foods-platform/foods-backend/internal/modules/billing/application"
	"github.com/foods-platform/foods-backend/internal/modules/billing/domain"
	thirdparties "github.com/foods-platform/foods-backend/internal/modules/thirdparties/contracts"
	shared "github.com/foods-platform/foods-backend/internal/platform/httpapi"
	"net/http"
)

type Benefits struct{ service *application.Benefits }

func NewBenefits(service *application.Benefits) *Benefits { return &Benefits{service} }
func benefitDecode(w http.ResponseWriter, r *http.Request, in any) bool {
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	if d.Decode(in) != nil {
		shared.Fail(w, 400, "invalid_benefit", "Revisa los datos del beneficio.")
		return false
	}
	return true
}
func (h *Benefits) Workspace(w http.ResponseWriter, r *http.Request) {
	out, err := h.service.Workspace(r.Context(), billingScope(r), r.URL.Query().Get("externalDirectory") != "paginated")
	billingResponse(w, 200, out, err)
}
func (h *Benefits) Group(w http.ResponseWriter, r *http.Request) {
	var in domain.BenefitGroupInput
	if !benefitDecode(w, r, &in) {
		return
	}
	out, err := h.service.Group(r.Context(), billingScope(r), r.PathValue("id"), in)
	billingResponse(w, 200, out, err)
}
func (h *Benefits) Member(w http.ResponseWriter, r *http.Request) {
	var in domain.BenefitMemberInput
	if !benefitDecode(w, r, &in) {
		return
	}
	out, err := h.service.Member(r.Context(), billingScope(r), in)
	billingResponse(w, 200, out, err)
}
func (h *Benefits) Members(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Changes []domain.BenefitMemberChange `json:"changes"`
	}
	if !benefitDecode(w, r, &in) {
		return
	}
	out, err := h.service.Members(r.Context(), billingScope(r), r.PathValue("id"), in.Changes)
	billingResponse(w, 200, out, err)
}
func (h *Benefits) Preview(w http.ResponseWriter, r *http.Request) {
	var in domain.BenefitInput
	if !benefitDecode(w, r, &in) {
		return
	}
	out, err := h.service.Preview(r.Context(), billingScope(r), r.PathValue("id"), in)
	billingResponse(w, 200, out, err)
}
func (h *Benefits) Apply(w http.ResponseWriter, r *http.Request) {
	var in domain.BenefitInput
	if !benefitDecode(w, r, &in) {
		return
	}
	out, err := h.service.Apply(r.Context(), billingScope(r), r.PathValue("id"), in)
	billingResponse(w, 200, out, err)
}
func (h *Benefits) Void(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Version string `json:"version"`
		Reason  string `json:"reason"`
	}
	if !benefitDecode(w, r, &in) {
		return
	}
	out, err := h.service.Void(r.Context(), billingScope(r), r.PathValue("id"), r.PathValue("benefitId"), in.Version, in.Reason)
	billingResponse(w, 200, out, err)
}
func (h *Benefits) Report(w http.ResponseWriter, r *http.Request) {
	out, err := h.service.Report(r.Context(), billingScope(r), r.URL.Query().Get("from"), r.URL.Query().Get("to"))
	billingResponse(w, 200, out, err)
}
func (h *Benefits) External(w http.ResponseWriter, r *http.Request) {
	var in thirdparties.LegacyInput
	if !benefitDecode(w, r, &in) {
		return
	}
	if id := r.PathValue("id"); id != "" {
		out, err := h.service.UpdateExternal(r.Context(), billingScope(r), id, in)
		billingResponse(w, 200, out, err)
		return
	}
	out, err := h.service.RegisterExternal(r.Context(), billingScope(r), in)
	billingResponse(w, 201, out, err)
}
