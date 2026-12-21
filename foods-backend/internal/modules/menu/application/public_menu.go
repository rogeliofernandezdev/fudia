package application

import (
	"context"
	"errors"
	"github.com/foods-platform/foods-backend/internal/modules/menu/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"strings"
)

func (a *Catalog) PublicMenu(ctx context.Context, s scope, q, productID string) ([]domain.PublicMenuItem, error) {
	day, err := a.repo.BusinessDate(ctx, s)
	if err != nil {
		return nil, menuFailure(apperror.Unavailable, "concierge_unavailable", "No pudimos determinar la fecha operativa.")
	}
	raw, err := a.repo.PublicMenu(ctx, s, domain.SearchTerms(q), strings.TrimSpace(productID), day)
	if err != nil {
		return nil, menuFailure(apperror.Unavailable, "concierge_unavailable", "No pudimos cargar la carta.")
	}
	recipesOn, err := a.recipesEnabled(ctx, s)
	if err != nil {
		return nil, menuFailure(apperror.Unavailable, "concierge_unavailable", "No pudimos validar las recetas.")
	}
	capacities := map[string]domain.RecipeCapacity{}
	if recipesOn && len(raw) > 0 {
		productIDs := make([]string, 0, len(raw))
		for _, v := range raw {
			productIDs = append(productIDs, v.Item.ProductID)
		}
		capacities, err = a.repo.RecipeCapacities(ctx, s, productIDs)
		if err != nil {
			return nil, menuFailure(apperror.Unavailable, "concierge_unavailable", "No pudimos validar el stock de recetas.")
		}
	}
	items := []domain.PublicMenuItem{}
	combos := []string{}
	for _, v := range raw {
		item := v.Item
		if cap, ok := capacities[item.ProductID]; ok {
			c := cap
			v.Availability.HasRecipe = true
			v.Availability.RecipeCapacity = &c
		}
		resolved := domain.ResolveAvailability(v.Availability, day.Format("2006-01-02"))
		item.Status = resolved.Status
		item.Remaining = resolved.Remaining
		if item.IsCombo && item.Status == "available" {
			combos = append(combos, item.ProductID)
		}
		items = append(items, item)
	}
	blocked, err := a.repo.BlockedCombos(ctx, s, combos, day, recipesOn)
	if err != nil {
		return nil, menuFailure(apperror.Unavailable, "concierge_unavailable", "No pudimos validar un menú.")
	}
	for i := range items {
		if blocked[items[i].ProductID] {
			items[i].Status = "sold_out"
		}
	}
	ids := make([]string, 0, len(items))
	for _, p := range items {
		ids = append(ids, p.ProductID)
	}
	views, err := a.productImageViews(ctx, s, ids, "medium", false)
	if err != nil {
		return nil, err
	}
	for i := range items {
		if v, ok := views[items[i].ProductID]; ok {
			items[i].ImageView = v.ImageView
			items[i].ImageURL = v.ImageURL
		}
	}
	return items, nil
}

// PublicMenuByIDs resuelve disponibilidad y metadatos en lote para un conjunto explícito de productos
// sin límite de 30 filas ni firmado de imágenes (usado en publicaciones masivas de delivery).
func (a *Catalog) PublicMenuByIDs(ctx context.Context, s scope, productIDs []string) ([]domain.PublicMenuItem, error) {
	if len(productIDs) == 0 {
		return []domain.PublicMenuItem{}, nil
	}
	day, err := a.repo.BusinessDate(ctx, s)
	if err != nil {
		return nil, menuFailure(apperror.Unavailable, "concierge_unavailable", "No pudimos determinar la fecha operativa.")
	}
	raw, err := a.repo.PublicMenuByIDs(ctx, s, productIDs, day)
	if err != nil {
		return nil, menuFailure(apperror.Unavailable, "concierge_unavailable", "No pudimos cargar la carta.")
	}
	recipesOn, err := a.recipesEnabled(ctx, s)
	if err != nil {
		return nil, menuFailure(apperror.Unavailable, "concierge_unavailable", "No pudimos validar las recetas.")
	}
	capacities := map[string]domain.RecipeCapacity{}
	if recipesOn && len(raw) > 0 {
		ids := make([]string, 0, len(raw))
		for _, v := range raw {
			ids = append(ids, v.Item.ProductID)
		}
		capacities, err = a.repo.RecipeCapacities(ctx, s, ids)
		if err != nil {
			return nil, menuFailure(apperror.Unavailable, "concierge_unavailable", "No pudimos validar las recetas.")
		}
	}
	items := make([]domain.PublicMenuItem, 0, len(raw))
	for _, v := range raw {
		item := v.Item
		if cap, ok := capacities[item.ProductID]; ok {
			c := cap
			v.Availability.HasRecipe = true
			v.Availability.RecipeCapacity = &c
		}
		resolved := domain.ResolveAvailability(v.Availability, day.Format("2006-01-02"))
		item.Status = resolved.Status
		item.Remaining = resolved.Remaining
		items = append(items, item)
	}
	return items, nil
}
func (a *Catalog) PublicCombo(ctx context.Context, s scope, id string) (domain.PublicComboDetail, error) {
	var result domain.PublicComboDetail
	id = strings.TrimSpace(id)
	day, err := a.repo.BusinessDate(ctx, s)
	if err != nil {
		return result, menuFailure(apperror.Unavailable, "combo_unavailable", "No pudimos determinar la fecha operativa.")
	}

	var out domain.PublicComboDetail
	var available bool
	err = func() error { var err error; out, available, err = a.repo.PublicCombo(ctx, s, id, day); return err }()
	if errors.Is(err, ErrNotFound) {
		return result, menuFailure(apperror.NotFound, "combo_not_found", "El menú o combo no existe.")
	}
	if err != nil {
		return result, menuFailure(apperror.Unavailable, "combo_unavailable", "No pudimos cargar el menú.")
	}
	if !available {
		return result, menuFailure(apperror.Conflict, "combo_unavailable", "Este menú o combo no está disponible en este momento.")
	}
	recipesOn, err := a.recipesEnabled(ctx, s)
	if err != nil {
		return result, menuFailure(apperror.Unavailable, "combo_unavailable", "No pudimos validar las recetas del local.")
	}
	viable, err := a.repo.ComboAvailable(ctx, s, id, day, recipesOn)
	if err != nil {
		return result, menuFailure(apperror.Unavailable, "combo_unavailable", "No pudimos validar las alternativas del menú.")
	}
	if !viable {
		return result, menuFailure(apperror.Conflict, "combo_unavailable", "Este menú no tiene suficientes alternativas disponibles.")
	}
	out.ID = id
	out.Groups, err = a.repo.PublicComboGroups(ctx, s, id, day, recipesOn)
	if err != nil {
		return result, menuFailure(apperror.Unavailable, "combo_unavailable", "No pudimos cargar los grupos del menú.")
	}
	views, err := a.productImageViews(ctx, s, []string{id}, "medium", false)
	if err != nil {
		return out, err
	}
	if v, ok := views[id]; ok {
		out.ImageView = v.ImageView
		out.ImageURL = v.ImageURL
	}
	return out, nil
}
func (a *Catalog) PublicModifiers(ctx context.Context, s scope, productID string) (domain.ModifierConfigView, error) {
	var result domain.ModifierConfigView
	productID = strings.TrimSpace(productID)
	var exists, isCombo bool
	if err := func() error {
		var err error
		exists, isCombo, err = a.repo.PublicModifierProduct(ctx, s, productID)
		return err
	}(); err != nil {
		return result, menuFailure(apperror.Unavailable, "modifiers_unavailable", "No pudimos validar el producto.")
	}
	if !exists {
		return result, menuFailure(apperror.NotFound, "product_not_found", "El producto no existe o está inactivo.")
	}
	if isCombo {
		return result, menuFailure(apperror.Conflict, "modifiers_not_supported_for_combo", "Este producto administra sus opciones como menú o combo.")
	}

	out, err := a.repo.Modifiers(ctx, s, productID)
	if err != nil {
		return result, menuFailure(apperror.Unavailable, "modifiers_unavailable", "No pudimos cargar los modificadores.")
	}
	return out, nil

}
