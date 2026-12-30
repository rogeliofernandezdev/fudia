package application

import (
	"context"
	"errors"
	"github.com/foods-platform/foods-backend/internal/modules/menu/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
	"strings"
)

func (a *Catalog) SetComboActive(ctx context.Context, s scope, id string, active bool) error {
	tag, err := a.repo.SetComboActive(ctx, s, id, struct{ Active *bool }{&active})
	if err != nil {
		return menuFailure(apperror.Unavailable, "combo_status_unavailable", "No pudimos actualizar el estado del menú.")
	}
	if tag == 0 {
		return menuFailure(apperror.NotFound, "combo_not_found", "El menú o combo no existe.")
	}
	action := "combo.deactivated"
	if active {
		action = "combo.activated"
	}
	_ = a.audit.Record(ctx, s, action, "product", id)
	return nil

}
func (a *Catalog) SaveCombo(ctx context.Context, s scope, id string, in domain.ComboInput) (map[string]string, error) {
	var result map[string]string
	if message := domain.ValidateCombo(in); message != "" {
		return result, menuFailure(apperror.Invalid, "invalid_combo", message)
	}
	tx, err := a.work.Begin(ctx, unitofwork.Options{})
	if err != nil {
		return result, menuFailure(apperror.Unavailable, "combo_unavailable", "No pudimos iniciar el registro.")
	}
	defer tx.Rollback(ctx)

	if id == "" {
		sku, skuErr := a.nextSKU(tx.Context(), s)
		if skuErr != nil {
			return result, menuFailure(apperror.Unavailable, "combo_unavailable", "No pudimos generar el código.")
		}
		err = func() error { var err error; id, err = a.repo.CreateComboProduct(tx.Context(), s, in, sku); return err }()
		if err == nil {
			_, err = a.repo.CreateCombo(tx.Context(), s, id)
		}
	} else {
		tag, updateErr := a.repo.UpdateCombo(tx.Context(), s, id, in)
		err = updateErr
		if err == nil && tag == 0 {
			err = ErrNotFound
		}
		if err == nil {
			_, err = a.repo.DeleteComboGroups(tx.Context(), s, id)
		}
	}
	if errors.Is(err, ErrNotFound) {
		return result, menuFailure(apperror.NotFound, "combo_not_found", "El menú o combo no existe.")
	}
	if err != nil {
		return result, menuFailure(apperror.Conflict, "combo_conflict", "No pudimos guardar el menú o combo.")
	}
	recipesOn, err := a.recipesEnabled(tx.Context(), s)
	if err != nil {
		return result, menuFailure(apperror.Unavailable, "combo_unavailable", "No pudimos validar las recetas.")
	}
	for groupIndex, group := range in.Groups {
		var groupID string
		err = func() error {
			var err error
			groupID, err = a.repo.CreateComboGroup(tx.Context(), s, id, group, groupIndex)
			return err
		}()
		if err != nil {
			return result, menuFailure(apperror.Conflict, "combo_conflict", "No pudimos guardar los grupos.")
		}
		for optionIndex, option := range group.Options {
			tag, optionErr := a.repo.CreateComboOption(tx.Context(), s, id, groupID, option, optionIndex, recipesOn)
			if optionErr != nil {
				return result, menuFailure(apperror.Conflict, "combo_option_conflict", "No pudimos guardar una de las alternativas.")
			}
			if tag == 0 {
				return result, menuFailure(apperror.Conflict, "combo_option_invalid", "Una alternativa no está disponible o su tope supera las existencias del local.")
			}
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return result, menuFailure(apperror.Unavailable, "combo_unavailable", "No pudimos confirmar el registro.")
	}
	_ = a.audit.Record(ctx, s, "combo.saved", "product", id)
	return map[string]string{"id": id}, nil

}
func (a *Catalog) Combos(ctx context.Context, s scope, f CatalogFilter) (ComboPage, error) {
	var out ComboPage
	out, err := a.repo.Combos(ctx, s, f)
	if err != nil {
		return out, menuFailure(apperror.Unavailable, "combos_unavailable", "No pudimos cargar los menús y combos.")
	}
	return out, nil
}
func (a *Catalog) OrderCombos(ctx context.Context, s scope, f CatalogFilter) (OrderComboPage, error) {
	var out OrderComboPage
	day, err := a.repo.BusinessDate(ctx, s)
	if err != nil {
		return out, menuFailure(apperror.Unavailable, "combos_unavailable", "No pudimos determinar la fecha operativa del local.")
	}
	recipesOn, err := a.recipesEnabled(ctx, s)
	if err != nil {
		return out, menuFailure(apperror.Unavailable, "combos_unavailable", "No pudimos validar las recetas.")
	}
	out, err = a.repo.OrderCombos(ctx, s, f, day, recipesOn)
	if err != nil {
		return out, menuFailure(apperror.Unavailable, "combos_unavailable", "No pudimos cargar los menús y combos.")
	}
	ids := make([]string, 0, len(out.Items))
	for _, p := range out.Items {
		ids = append(ids, p.ID)
	}
	views, err := a.productImageViews(ctx, s, ids, "thumbnail", false)
	if err != nil {
		return out, err
	}
	for i := range out.Items {
		if v, ok := views[out.Items[i].ID]; ok {
			out.Items[i].ImageView = v.ImageView
			out.Items[i].ImageURL = v.ImageURL
		}
	}
	return out, nil
}
func (a *Catalog) Combo(ctx context.Context, s scope, id string) (domain.Combo, error) {
	var out domain.Combo
	out, err := a.repo.Combo(ctx, s, id)
	if errors.Is(err, ErrNotFound) {
		return out, menuFailure(apperror.NotFound, "combo_not_found", "El menú o combo no existe.")
	}
	if err != nil {
		return out, menuFailure(apperror.Unavailable, "combo_unavailable", "No pudimos cargar el menú.")
	}
	return out, nil
}

// OrderComboSnapshot retains availability even for an inactive requested menu.
type OrderComboSnapshot struct {
	Combo     domain.OrderCombo
	Available bool
}

// OrderComboDetails shares one read-only snapshot across all requested menus.
// Metadata, stock and recipe reads are batched; image signing happens after commit.
func (a *Catalog) OrderComboDetails(ctx context.Context, s scope, ids []string) ([]domain.OrderCombo, error) {
	out := make([]domain.OrderCombo, 0, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	tx, err := a.work.Begin(ctx, unitofwork.Options{ReadOnly: true, RepeatableRead: true})
	if err != nil {
		return nil, menuFailure(apperror.Unavailable, "combo_unavailable", "No pudimos iniciar la consulta de menús.")
	}
	defer tx.Rollback(ctx)
	tctx := tx.Context()
	day, err := a.repo.BusinessDate(tctx, s)
	if err != nil {
		return nil, menuFailure(apperror.Unavailable, "combo_unavailable", "No pudimos determinar la fecha operativa del local.")
	}
	snapshots, err := a.repo.OrderComboDetails(tctx, s, ids, day)
	if err != nil {
		return nil, menuFailure(apperror.Unavailable, "combo_unavailable", "No pudimos cargar los menús.")
	}
	productIDs := []string{}
	seen := map[string]bool{}
	for _, id := range ids {
		snapshot, found := snapshots[strings.ToLower(id)]
		if !found {
			return nil, menuFailure(apperror.NotFound, "combo_not_found", "El menú o combo no existe.")
		}
		if !snapshot.Available {
			return nil, menuFailure(apperror.Conflict, "combo_unavailable", "Este menú o combo no está disponible en este momento.")
		}
		out = append(out, snapshot.Combo)
		for _, group := range snapshot.Combo.Groups {
			for _, option := range group.Options {
				if !seen[option.ProductID] {
					productIDs = append(productIDs, option.ProductID)
					seen[option.ProductID] = true
				}
			}
		}
	}
	physical := map[string]domain.AvailabilityItem{}
	if len(productIDs) > 0 {
		// This is an internal list of all shared components, not a browser page.
		raw, _, readErr := a.repo.Availability(tctx, s, CatalogFilter{Page: 1, Size: len(productIDs), ProductIDs: productIDs}, day, false)
		if readErr != nil {
			return nil, menuFailure(apperror.Unavailable, "combo_unavailable", "No pudimos comprobar las existencias de las opciones.")
		}
		if _, capErr := a.applyRecipeCapacities(tctx, s, raw); capErr != nil {
			return nil, menuFailure(apperror.Unavailable, "combo_unavailable", "No pudimos validar las recetas de las opciones.")
		}
		for _, snapshot := range raw {
			item := domain.ResolveAvailability(snapshot, day.Format("2006-01-02"))
			physical[item.ProductID] = item
		}
	}
	for ci := range out {
		for gi := range out[ci].Groups {
			for oi := range out[ci].Groups[gi].Options {
				option := &out[ci].Groups[gi].Options[oi]
				item, found := physical[option.ProductID]
				option.Remaining = item.Remaining
				option.Available = option.Available && found && (item.Status == "available" || item.Status == "low") && (option.QuotaRemaining == nil || *option.QuotaRemaining >= float64(option.Quantity)) && (option.Remaining == nil || *option.Remaining >= float64(option.Quantity))
			}
		}
	}
	var records map[string]domain.ImageRecord
	if a.direct != nil {
		records, err = a.direct.repo.ForProducts(tctx, s, ids)
		if err != nil {
			return nil, menuFailure(apperror.Unavailable, "images_unavailable", "No pudimos cargar las imágenes del catálogo.")
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return nil, menuFailure(apperror.Unavailable, "combo_unavailable", "No pudimos completar la consulta de menús.")
	}
	views, err := a.imageViews(ctx, records, "medium", false)
	if err != nil {
		return nil, err
	}
	for i := range out {
		if v, ok := views[out[i].ID]; ok {
			out[i].ImageView = v.ImageView
			out[i].ImageURL = v.ImageURL
		}
	}
	return out, nil
}

func (a *Catalog) OrderCombo(ctx context.Context, s scope, id string) (domain.OrderCombo, error) {
	out, err := a.OrderComboDetails(ctx, s, []string{id})
	if err != nil {
		return domain.OrderCombo{}, err
	}
	return out[0], nil
}

type ComboPage struct {
	Items    []domain.ComboSummary `json:"items"`
	Total    int                   `json:"total"`
	Page     int                   `json:"page"`
	PageSize int                   `json:"pageSize"`
}
type OrderComboPage struct {
	Items    []domain.OrderComboSummary `json:"items"`
	Total    int                        `json:"total"`
	Page     int                        `json:"page"`
	PageSize int                        `json:"pageSize"`
}
