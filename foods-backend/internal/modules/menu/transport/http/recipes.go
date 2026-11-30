package http

import (
	"encoding/json"
	"github.com/foods-platform/foods-backend/internal/modules/menu/domain"
	shared "github.com/foods-platform/foods-backend/internal/platform/httpapi"
	"net/http"
)

func (h *Catalog) GetRecipePricingSettings(w http.ResponseWriter, r *http.Request) {
	out, err := h.service.RecipePricingSettings(r.Context(), menuScope(r))
	respond(w, 200, out, err)
}
func (h *Catalog) SaveRecipePricingSettings(w http.ResponseWriter, r *http.Request) {
	var in domain.RecipePricingSettings
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		shared.Fail(w, 400, "invalid_recipe_pricing", "Indica un porcentaje mayor que 0 y hasta 100.")
		return
	}
	out, err := h.service.SaveRecipePricingSettings(r.Context(), menuScope(r), in)
	respond(w, 200, out, err)
}

func (h *Catalog) ListRecipes(w http.ResponseWriter, r *http.Request) {
	out, err := h.service.Recipes(r.Context(), menuScope(r), catalogFilter(r))
	respond(w, 200, out, err)
}
func (h *Catalog) GetRecipe(w http.ResponseWriter, r *http.Request) {
	out, err := h.service.Recipe(r.Context(), menuScope(r), r.PathValue("productId"))
	respond(w, 200, out, err)
}
func (h *Catalog) SaveRecipe(w http.ResponseWriter, r *http.Request) {
	var in domain.RecipeInput
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		shared.Fail(w, 400, "invalid_recipe", "Indica rendimiento e insumos válidos.")
		return
	}
	out, err := h.service.SaveRecipe(r.Context(), menuScope(r), r.PathValue("productId"), in)
	respond(w, 200, out, err)
}
