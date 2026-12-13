package application

import (
	"context"
	"errors"
	"testing"

	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
)

type recipeModuleAccess struct {
	modules map[string]bool
	reads   int
	err     error
}

func (a *recipeModuleAccess) ActiveModules(context.Context, string) (map[string]bool, error) {
	a.reads++
	return a.modules, a.err
}

func TestRecipeAccessSharesOnlyOneTransactionAndScope(t *testing.T) {
	access := &recipeModuleAccess{modules: map[string]bool{"recetas": true, "inventario": true}}
	stock := NewStock(nil, nil, nil).WithModuleAccess(access)
	actor := scope{OrganizationID: "restaurant-a", LocationID: "location-a", UserID: "waiter"}
	tx := unitofwork.WithMemo(context.Background())
	for range 3 {
		enabled, err := stock.recipesEnabled(tx, actor)
		if err != nil || !enabled {
			t.Fatalf("enabled=%t err=%v", enabled, err)
		}
	}
	if access.reads != 1 {
		t.Fatalf("one consumption transaction reread its modules %d times", access.reads)
	}
	// A different company/location must never borrow the first decision.
	access.modules = map[string]bool{"recetas": true, "inventario": false}
	other := actor
	other.OrganizationID, other.LocationID = "restaurant-b", "location-b"
	if enabled, err := stock.recipesEnabled(tx, other); err != nil || enabled || access.reads != 2 {
		t.Fatalf("scope was not reauthorized: enabled=%t err=%v reads=%d", enabled, err, access.reads)
	}
	// The next transaction sees changes even for the original actor.
	if enabled, err := stock.recipesEnabled(unitofwork.WithMemo(context.Background()), actor); err != nil || enabled || access.reads != 3 {
		t.Fatalf("new transaction reused old entitlements: enabled=%t err=%v reads=%d", enabled, err, access.reads)
	}
	// Calls without a transaction keep fresh reads rather than a singleton cache.
	for range 2 {
		if _, err := stock.recipesEnabled(context.Background(), actor); err != nil {
			t.Fatal(err)
		}
	}
	if access.reads != 5 {
		t.Fatalf("direct reads were cached across operations: %d", access.reads)
	}
}

func TestRecipeAccessDoesNotCacheErrors(t *testing.T) {
	access := &recipeModuleAccess{modules: map[string]bool{"recetas": true, "inventario": true}, err: errors.New("unavailable")}
	stock := NewStock(nil, nil, nil).WithModuleAccess(access)
	ctx := unitofwork.WithMemo(context.Background())
	if _, err := stock.recipesEnabled(ctx, scope{}); err == nil {
		t.Fatal("an unavailable entitlement source must fail")
	}
	access.err = nil
	if enabled, err := stock.recipesEnabled(ctx, scope{}); err != nil || !enabled || access.reads != 2 {
		t.Fatalf("failed read became sticky: enabled=%t err=%v reads=%d", enabled, err, access.reads)
	}
}
