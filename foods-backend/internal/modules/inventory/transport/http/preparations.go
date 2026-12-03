package http

import (
	"encoding/json"
	"net/http"

	"github.com/foods-platform/foods-backend/internal/modules/inventory/application"
	"github.com/foods-platform/foods-backend/internal/modules/inventory/domain"
	shared "github.com/foods-platform/foods-backend/internal/platform/httpapi"
)

func (h *Stock) ListPreparationRecipes(w http.ResponseWriter, r *http.Request) {
	items, err := h.service.PreparationRecipes(r.Context(), stockScope(r))
	stockResponse(w, 200, map[string]any{"items": items}, err)
}

func (h *Stock) ListPreparations(w http.ResponseWriter, r *http.Request) {
	page, size := shared.PageParams(r)
	q := r.URL.Query()
	out, err := h.service.ListPreparations(r.Context(), stockScope(r), application.PreparationsFilter{
		Status:    q.Get("status"),
		ProductID: q.Get("productId"),
		From:      q.Get("from"),
		To:        q.Get("to"),
		Page:      page,
		Size:      size,
	})
	stockResponse(w, 200, out, err)
}

func (h *Stock) CreatePreparation(w http.ResponseWriter, r *http.Request) {
	var in domain.KitchenBatchCreateInput
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		shared.Fail(w, 400, "invalid_preparation", "Revisa los datos del lote de preparación.")
		return
	}
	out, err := h.service.CreatePreparation(r.Context(), stockScope(r), in)
	stockResponse(w, 201, out, err)
}

func (h *Stock) ClosePreparation(w http.ResponseWriter, r *http.Request) {
	var in domain.KitchenBatchCloseInput
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		shared.Fail(w, 400, "invalid_preparation_close", "Revisa los datos de cierre del lote.")
		return
	}
	out, err := h.service.ClosePreparation(r.Context(), stockScope(r), r.PathValue("id"), in)
	stockResponse(w, 200, out, err)
}

func (h *Stock) VoidPreparation(w http.ResponseWriter, r *http.Request) {
	out, err := h.service.VoidPreparation(r.Context(), stockScope(r), r.PathValue("id"))
	stockResponse(w, 200, out, err)
}
