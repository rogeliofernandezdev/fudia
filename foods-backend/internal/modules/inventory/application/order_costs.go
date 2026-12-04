package application

import (
	"context"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"sort"
)

// Even a notes-only edit replaces its commercial lines. Lock all their products
// before reading recipes; a zero quantity delta would otherwise take no locks.
func (a *Stock) LockOrderCostProducts(ctx context.Context, s scope, products map[string]float64) error {
	ids := make([]string, 0, len(products))
	for id := range products {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	if len(ids) == 0 {
		return nil
	}
	if _, err := a.repo.LockQuantityProducts(ctx, s, ids); err != nil {
		return stockFailure(apperror.Unavailable, "order_costs_unavailable", "No pudimos validar el costo de los productos del pedido.")
	}
	return nil
}

func (a *Stock) CaptureOrderCosts(ctx context.Context, s scope, orderID string) error {
	enabled, err := a.recipesEnabled(ctx, s)
	if err == nil {
		err = a.repo.CaptureOrderCosts(ctx, s, orderID, enabled)
	}
	if err != nil {
		return stockFailure(apperror.Unavailable, "order_costs_unavailable", "No pudimos registrar el costo de los productos del pedido.")
	}
	return nil
}
