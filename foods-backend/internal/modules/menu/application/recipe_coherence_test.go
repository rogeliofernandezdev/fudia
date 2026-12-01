package application

import (
	"context"
	inventorycontracts "github.com/foods-platform/foods-backend/internal/modules/inventory/contracts"
	"github.com/foods-platform/foods-backend/internal/modules/menu/domain"
	"testing"
	"time"
)

type stubEntitlement struct {
	modules map[string]bool
}

func (e stubEntitlement) ModuleEntitled(_ context.Context, _, key string) (bool, error) {
	return e.modules[key], nil
}

type stubRecipeUnits struct {
	normalized map[string]inventorycontracts.RecipeQuantity
}

func (u stubRecipeUnits) NormalizeRecipeQuantity(_ context.Context, _ scope, itemID string, _ float64, _ string) (inventorycontracts.RecipeQuantity, error) {
	return u.normalized[itemID], nil
}

type recipeCoherenceRepo struct {
	CatalogRepository
	productName        string
	quantityControl    string
	portionQuantity    *int
	soldQuantity       int
	manualStatus       string
	hasDailyRow        bool
	hasRecipe          bool
	recipeYield        string
	recipeIngredients  []domain.RecipeCapacityIngredient
	ingredientStocks   map[string]domain.RecipeCapacityIngredient
	capacities         map[string]domain.RecipeCapacity
	products           ProductPage
	availability       []domain.AvailabilitySnapshot
	savedRecipe        bool
	updatedAvail       bool
}

func (r *recipeCoherenceRepo) BusinessDate(context.Context, scope) (time.Time, error) {
	return time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC), nil
}
func (r *recipeCoherenceRepo) LockRecipeProduct(context.Context, scope, string) (string, string, error) {
	return r.productName, r.quantityControl, nil
}
func (r *recipeCoherenceRepo) LockAvailabilityProduct(context.Context, scope, string) (string, error) {
	return r.quantityControl, nil
}
func (r *recipeCoherenceRepo) LockDailyAvailability(context.Context, scope, string, time.Time) (*int, int, string, string, error) {
	if !r.hasDailyRow {
		return nil, 0, "", "", ErrNotFound
	}
	return r.portionQuantity, r.soldQuantity, r.manualStatus, "", nil
}
func (r *recipeCoherenceRepo) RecipeIngredientStocks(context.Context, scope, []string) (map[string]domain.RecipeCapacityIngredient, error) {
	return r.ingredientStocks, nil
}
func (r *recipeCoherenceRepo) ProductRecipeStock(context.Context, scope, string) (string, []domain.RecipeCapacityIngredient, bool, error) {
	return r.recipeYield, r.recipeIngredients, r.hasRecipe, nil
}
func (r *recipeCoherenceRepo) SaveRecipe(context.Context, scope, string, domain.RecipeInput) (string, error) {
	r.savedRecipe = true
	return "recipe-1", nil
}
func (r *recipeCoherenceRepo) DeleteRecipeIngredients(context.Context, scope, string) (int64, error) {
	return 0, nil
}
func (r *recipeCoherenceRepo) CreateRecipeIngredient(context.Context, scope, string, domain.RecipeIngredientInput) (int64, error) {
	return 1, nil
}
func (r *recipeCoherenceRepo) UpdateAvailability(context.Context, scope, string, time.Time, domain.AvailabilityInput) (int64, error) {
	r.updatedAvail = true
	return 1, nil
}
func (r *recipeCoherenceRepo) AuditAvailability(context.Context, scope, string, time.Time, domain.AvailabilityInput, *int, int, string) (int64, error) {
	return 1, nil
}
func (r *recipeCoherenceRepo) Products(context.Context, scope, CatalogFilter) (ProductPage, error) {
	return r.products, nil
}
func (r *recipeCoherenceRepo) RecipeCapacities(context.Context, scope, []string) (map[string]domain.RecipeCapacity, error) {
	return r.capacities, nil
}
func (r *recipeCoherenceRepo) Availability(context.Context, scope, CatalogFilter, time.Time, bool) ([]domain.AvailabilitySnapshot, int, error) {
	out := make([]domain.AvailabilitySnapshot, len(r.availability))
	copy(out, r.availability)
	return out, len(out), nil
}
func (r *recipeCoherenceRepo) BlockedCombos(context.Context, scope, []string, time.Time, bool) (map[string]bool, error) {
	return map[string]bool{}, nil
}

func TestSaveRecipeBlocksWhenExistingPortionsExceedIngredientStock(t *testing.T) {
	quota := 6
	events := []string{}
	repo := &recipeCoherenceRepo{
		productName:     "Lomo saltado",
		quantityControl: "portions",
		portionQuantity: &quota,
		soldQuantity:    0,
		manualStatus:    "available",
		hasDailyRow:     true,
		ingredientStocks: map[string]domain.RecipeCapacityIngredient{
			"item-carne": {InventoryItemID: "item-carne", Name: "Carne", Unit: "kg", AvailableStock: "0.5"},
		},
	}
	qty := 100.0
	service := NewCatalog(repo, catalogWork{&events}, noAudit{}, nil).
		WithModuleAccess(stubEntitlement{modules: map[string]bool{"recetas": true, "inventario": true}}).
		WithRecipeUnits(stubRecipeUnits{normalized: map[string]inventorycontracts.RecipeQuantity{
			"item-carne": {BaseQuantity: "0.1", ConsumptionQuantity: "100", ConsumptionUnit: "g", Factor: "0.001"},
		}})

	_, err := service.SaveRecipe(context.Background(), scope{OrganizationID: "org-1", LocationID: "loc-1"}, "prod-lomo", domain.RecipeInput{
		YieldQuantity: 1,
		Active:        true,
		Items: []domain.RecipeIngredientInput{
			{InventoryItemID: "item-carne", ConsumptionUnit: "g", ConsumptionQuantity: &qty, WastePercent: 0},
		},
	})
	if errorCode(err) != "insufficient_recipe_stock" {
		t.Fatalf("expected insufficient_recipe_stock, got %v", err)
	}
	if repo.savedRecipe {
		t.Fatal("recipe must not be persisted when pending portions exceed ingredient stock")
	}

	// Lowering pending portions to 5 (or having 2 sold out of 7) allows saving.
	quota7 := 7
	repo.portionQuantity = &quota7
	repo.soldQuantity = 2
	if _, err = service.SaveRecipe(context.Background(), scope{OrganizationID: "org-1", LocationID: "loc-1"}, "prod-lomo", domain.RecipeInput{
		YieldQuantity: 1,
		Active:        true,
		Items: []domain.RecipeIngredientInput{
			{InventoryItemID: "item-carne", ConsumptionUnit: "g", ConsumptionQuantity: &qty, WastePercent: 0},
		},
	}); err != nil {
		t.Fatalf("expected 5 pending portions to fit 500 g of meat, got %v", err)
	}
	if !repo.savedRecipe {
		t.Fatal("expected recipe to be saved")
	}

	// Deactivating a recipe (active: false) is allowed even if quota exceeds stock.
	repo.savedRecipe = false
	repo.portionQuantity = &quota
	repo.soldQuantity = 0
	if _, err = service.SaveRecipe(context.Background(), scope{OrganizationID: "org-1", LocationID: "loc-1"}, "prod-lomo", domain.RecipeInput{
		YieldQuantity: 1,
		Active:        false,
		Items: []domain.RecipeIngredientInput{
			{InventoryItemID: "item-carne", ConsumptionUnit: "g", ConsumptionQuantity: &qty, WastePercent: 0},
		},
	}); err != nil {
		t.Fatalf("inactive recipe should save regardless of current stock, got %v", err)
	}
}

func TestUpdateAvailabilityValidatesRecipeOnlyWhenPlanIncludesRecipes(t *testing.T) {
	carne := domain.RecipeCapacityIngredient{
		InventoryItemID:   "item-carne",
		Name:              "Carne",
		Unit:              "kg",
		ConsumptionUnit:   "g",
		ConsumptionFactor: "0.001",
		Quantity:          "0.1",
		WastePercent:      "0",
		AvailableStock:    "0.5",
	}

	t.Run("plan with recipes blocks 6 portions and allows 5", func(t *testing.T) {
		events := []string{}
		repo := &recipeCoherenceRepo{
			quantityControl:   "portions",
			hasDailyRow:       false,
			hasRecipe:         true,
			recipeYield:       "1",
			recipeIngredients: []domain.RecipeCapacityIngredient{carne},
		}
		service := NewCatalog(repo, catalogWork{&events}, noAudit{}, nil).
			WithModuleAccess(stubEntitlement{modules: map[string]bool{"recetas": true, "inventario": true}})

		six := 6
		err := service.UpdateAvailability(context.Background(), scope{OrganizationID: "org-1", LocationID: "loc-1"}, "prod-lomo", domain.AvailabilityInput{
			Status:          "available",
			PortionQuantity: &six,
			ReasonCode:      "extra_production",
		})
		if errorCode(err) != "insufficient_recipe_stock" {
			t.Fatalf("expected insufficient_recipe_stock for 6 portions, got %v", err)
		}
		if repo.updatedAvail {
			t.Fatal("availability must not update when stock is insufficient")
		}

		five := 5
		if err = service.UpdateAvailability(context.Background(), scope{OrganizationID: "org-1", LocationID: "loc-1"}, "prod-lomo", domain.AvailabilityInput{
			Status:          "available",
			PortionQuantity: &five,
			ReasonCode:      "extra_production",
		}); err != nil {
			t.Fatalf("expected 5 portions to succeed, got %v", err)
		}
		if !repo.updatedAvail {
			t.Fatal("expected availability update")
		}
	})

	t.Run("plan without recipes ignores recipe stock", func(t *testing.T) {
		events := []string{}
		repo := &recipeCoherenceRepo{
			quantityControl:   "portions",
			hasDailyRow:       false,
			hasRecipe:         true,
			recipeYield:       "1",
			recipeIngredients: []domain.RecipeCapacityIngredient{carne},
		}
		service := NewCatalog(repo, catalogWork{&events}, noAudit{}, nil).
			WithModuleAccess(stubEntitlement{modules: map[string]bool{"recetas": false, "inventario": true}})

		six := 6
		if err := service.UpdateAvailability(context.Background(), scope{OrganizationID: "org-1", LocationID: "loc-1"}, "prod-lomo", domain.AvailabilityInput{
			Status:          "available",
			PortionQuantity: &six,
			ReasonCode:      "extra_production",
		}); err != nil {
			t.Fatalf("plan without recipes must not block manual portions, got %v", err)
		}
	})
}

func TestProductsAndAvailabilityApplyRecipeCapsByPlan(t *testing.T) {
	ten := 10.0
	quota := 10
	baseProducts := ProductPage{
		Items: []domain.ProductListItem{
			{Product: domain.Product{ID: "p-portions", QuantityControl: "portions", HasRecipe: true}, AvailableQuantity: &ten},
			{Product: domain.Product{ID: "p-none", QuantityControl: "none", HasRecipe: true}, AvailableQuantity: nil},
		},
	}
	baseAvail := []domain.AvailabilitySnapshot{
		{Item: domain.AvailabilityItem{ProductID: "p-portions", QuantityControl: "portions", PortionQuantity: &quota}, ManualStatus: "available", ScheduleAvailable: true},
		{Item: domain.AvailabilityItem{ProductID: "p-none", QuantityControl: "none"}, ManualStatus: "available", ScheduleAvailable: true},
	}
	caps := map[string]domain.RecipeCapacity{
		"p-portions": {MaxPortions: 5, LimitingIngredient: "Carne"},
		"p-none":     {MaxPortions: 2, LimitingIngredient: "Papa"},
	}

	// With recipes enabled.
	repoOn := &recipeCoherenceRepo{products: baseProducts, availability: baseAvail, capacities: caps}
	svcOn := NewCatalog(repoOn, nil, noAudit{}, nil).
		WithModuleAccess(stubEntitlement{modules: map[string]bool{"recetas": true, "inventario": true}})
	prods, err := svcOn.Products(context.Background(), scope{OrganizationID: "org-1", LocationID: "loc-1"}, CatalogFilter{Page: 1, Size: 10})
	if err != nil {
		t.Fatalf("products error: %v", err)
	}
	if prods.Items[0].AvailableQuantity == nil || *prods.Items[0].AvailableQuantity != 5 {
		t.Fatalf("expected portions product capped to 5, got %+v", prods.Items[0].AvailableQuantity)
	}
	if prods.Items[1].AvailableQuantity == nil || *prods.Items[1].AvailableQuantity != 2 {
		t.Fatalf("expected none product derived as 2, got %+v", prods.Items[1].AvailableQuantity)
	}

	avail, err := svcOn.Availability(context.Background(), scope{OrganizationID: "org-1", LocationID: "loc-1"}, CatalogFilter{Page: 1, Size: 10}, false)
	if err != nil {
		t.Fatalf("availability error: %v", err)
	}
	if avail.Items[0].Remaining == nil || *avail.Items[0].Remaining != 5 || avail.Items[0].Source != "recipe" {
		t.Fatalf("expected portions item capped to 5 from recipe, got %+v", avail.Items[0])
	}
	if avail.Items[1].Remaining == nil || *avail.Items[1].Remaining != 2 || avail.Items[1].Status != "low" {
		t.Fatalf("expected none item derived as 2 low, got %+v", avail.Items[1])
	}

	// Without recipes enabled.
	tenFresh := 10.0
	repoOff := &recipeCoherenceRepo{
		products: ProductPage{Items: []domain.ProductListItem{
			{Product: domain.Product{ID: "p-portions", QuantityControl: "portions", HasRecipe: true}, AvailableQuantity: &tenFresh},
			{Product: domain.Product{ID: "p-none", QuantityControl: "none", HasRecipe: true}, AvailableQuantity: nil},
		}},
		availability: baseAvail,
		capacities:   caps,
	}
	svcOff := NewCatalog(repoOff, nil, noAudit{}, nil).
		WithModuleAccess(stubEntitlement{modules: map[string]bool{"recetas": false, "inventario": true}})
	prodsOff, err := svcOff.Products(context.Background(), scope{OrganizationID: "org-1", LocationID: "loc-1"}, CatalogFilter{Page: 1, Size: 10})
	if err != nil {
		t.Fatalf("products off error: %v", err)
	}
	if prodsOff.Items[0].AvailableQuantity == nil || *prodsOff.Items[0].AvailableQuantity != 10 || prodsOff.Items[1].AvailableQuantity != nil {
		t.Fatalf("plan without recipes must keep raw availability, got %+v", prodsOff.Items)
	}
}
