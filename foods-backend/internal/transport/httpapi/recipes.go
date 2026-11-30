package httpapi

import (
	"net/http"
)

func (a *API) getRecipePricingSettings(w http.ResponseWriter, r *http.Request) {
	a.handlers.MenuCatalog.GetRecipePricingSettings(w, r)
}
func (a *API) saveRecipePricingSettings(w http.ResponseWriter, r *http.Request) {
	a.handlers.MenuCatalog.SaveRecipePricingSettings(w, r)
}

func (a *API) listRecipes(w http.ResponseWriter, r *http.Request) {
	a.handlers.MenuCatalog.ListRecipes(w, r)
}
func (a *API) getRecipe(w http.ResponseWriter, r *http.Request) {
	a.handlers.MenuCatalog.GetRecipe(w, r)
}
func (a *API) saveRecipe(w http.ResponseWriter, r *http.Request) {
	a.handlers.MenuCatalog.SaveRecipe(w, r)
}
