package httpapi

import (
	"net/http"
)

func (a *API) listInventory(w http.ResponseWriter, r *http.Request) {
	a.handlers.InventoryStock.ListInventory(w, r)
}
func (a *API) listInventoryProducts(w http.ResponseWriter, r *http.Request) {
	a.handlers.InventoryStock.ListInventoryProducts(w, r)
}
func (a *API) createInventoryEntry(w http.ResponseWriter, r *http.Request) {
	a.handlers.InventoryStock.CreateInventoryEntry(w, r)
}
func (a *API) listInventoryAdjustmentReasons(w http.ResponseWriter, r *http.Request) {
	a.handlers.InventoryStock.ListInventoryAdjustmentReasons(w, r)
}
func (a *API) createInventoryAdjustment(w http.ResponseWriter, r *http.Request) {
	a.handlers.InventoryStock.CreateInventoryAdjustment(w, r)
}
func (a *API) listInventoryMovements(w http.ResponseWriter, r *http.Request) {
	a.handlers.InventoryStock.ListInventoryMovements(w, r)
}
func (a *API) listPreparationRecipes(w http.ResponseWriter, r *http.Request) {
	a.handlers.InventoryStock.ListPreparationRecipes(w, r)
}
func (a *API) listPreparations(w http.ResponseWriter, r *http.Request) {
	a.handlers.InventoryStock.ListPreparations(w, r)
}
func (a *API) createPreparation(w http.ResponseWriter, r *http.Request) {
	a.handlers.InventoryStock.CreatePreparation(w, r)
}
func (a *API) closePreparation(w http.ResponseWriter, r *http.Request) {
	a.handlers.InventoryStock.ClosePreparation(w, r)
}
func (a *API) voidPreparation(w http.ResponseWriter, r *http.Request) {
	a.handlers.InventoryStock.VoidPreparation(w, r)
}
