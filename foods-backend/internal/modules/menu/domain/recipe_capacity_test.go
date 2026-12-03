package domain

import (
	"strings"
	"testing"
)

func TestEvaluateRecipeCapacityAndShortage(t *testing.T) {
	carne := RecipeCapacityIngredient{
		InventoryItemID:   "item-carne",
		Name:              "Carne",
		Unit:              "kg",
		ConsumptionUnit:   "g",
		ConsumptionFactor: "0.001",
		Quantity:          "0.1",
		WastePercent:      "0",
		AvailableStock:    "0.5",
	}

	cap, ok := EvaluateRecipeCapacity("1", []RecipeCapacityIngredient{carne})
	if !ok {
		t.Fatal("expected valid recipe capacity")
	}
	if cap.MaxPortions != 5 || cap.LimitingIngredient != "Carne" {
		t.Fatalf("got %+v want MaxPortions=5 LimitingIngredient=Carne", cap)
	}

	if shortage := CheckRecipeStockForPortions(5, "1", []RecipeCapacityIngredient{carne}); shortage != nil {
		t.Fatalf("expected 5 portions to fit 500 g, got shortage %+v", shortage)
	}

	shortage := CheckRecipeStockForPortions(6, "1", []RecipeCapacityIngredient{carne})
	if shortage == nil {
		t.Fatal("expected shortage for 6 portions with 500 g of meat")
	}
	if shortage.IngredientName != "Carne" || shortage.MaxPortions != 5 || shortage.Required != "600" || shortage.Available != "500" || shortage.Unit != "g" {
		t.Fatalf("unexpected shortage: %+v", shortage)
	}

	availMsg := FormatAvailabilityRecipeShortage(6, 0, *shortage)
	if !strings.Contains(availMsg, "Carne") || !strings.Contains(availMsg, "600 g") || !strings.Contains(availMsg, "500 g") || !strings.Contains(availMsg, "hasta 5") {
		t.Fatalf("unexpected availability message: %s", availMsg)
	}

	availSoldMsg := FormatAvailabilityRecipeShortage(6, 2, *shortage)
	if !strings.Contains(availSoldMsg, "cupo máximo hoy: 7") {
		t.Fatalf("expected total daily cap 7 (2 sold + 5 max), got: %s", availSoldMsg)
	}

	saveMsg := FormatSaveRecipeShortage("Lomo saltado", 6, *shortage)
	if !strings.Contains(saveMsg, "Lomo saltado") || !strings.Contains(saveMsg, "600 g") || !strings.Contains(saveMsg, "500 g") || !strings.Contains(saveMsg, "para 5") {
		t.Fatalf("unexpected save recipe message: %s", saveMsg)
	}
}

func TestEvaluateRecipeCapacityWithWasteYieldAndMultipleIngredients(t *testing.T) {
	items := []RecipeCapacityIngredient{
		{
			InventoryItemID:   "item-carne",
			Name:              "Carne",
			Unit:              "kg",
			ConsumptionUnit:   "g",
			ConsumptionFactor: "0.001",
			Quantity:          "0.4", // 400 g for 4 portions = 100 g/portion net
			WastePercent:      "10",  // 10% waste (yield 90%) = 111.111... g/portion -> 500 g / 111.111 g = 4 portions
			AvailableStock:    "0.5",
		},
		{
			InventoryItemID:   "item-papa",
			Name:              "Papa",
			Unit:              "kg",
			ConsumptionUnit:   "g",
			ConsumptionFactor: "0.001",
			Quantity:          "0.8", // 800 g for 4 portions = 200 g/portion -> 500 g / 200 g = 2 portions
			WastePercent:      "0",
			AvailableStock:    "0.5",
		},
	}

	cap, ok := EvaluateRecipeCapacity("4", items)
	if !ok {
		t.Fatal("expected valid recipe capacity")
	}
	if cap.MaxPortions != 2 || cap.LimitingIngredient != "Papa" {
		t.Fatalf("got %+v want MaxPortions=2 LimitingIngredient=Papa", cap)
	}

	shortage := CheckRecipeStockForPortions(3, "4", items)
	if shortage == nil || shortage.IngredientName != "Papa" || shortage.MaxPortions != 2 || shortage.Required != "600" || shortage.Available != "500" {
		t.Fatalf("unexpected shortage: %+v", shortage)
	}

	// 100 g netos con 50% de merma requieren 200 g brutos por porción (100 / (1 - 0.50)).
	palta := RecipeCapacityIngredient{
		InventoryItemID:   "item-palta",
		Name:              "Palta",
		Unit:              "kg",
		ConsumptionUnit:   "g",
		ConsumptionFactor: "0.001",
		Quantity:          "0.1",
		WastePercent:      "50",
		AvailableStock:    "0.5",
	}
	paltaCap, ok := EvaluateRecipeCapacity("1", []RecipeCapacityIngredient{palta})
	if !ok || paltaCap.MaxPortions != 2 {
		t.Fatalf("500 g with 100 g net at 50%% waste must yield 2 portions (200 g gross each), got %+v ok=%v", paltaCap, ok)
	}
	if paltaShortage := CheckRecipeStockForPortions(3, "1", []RecipeCapacityIngredient{palta}); paltaShortage == nil || paltaShortage.Required != "600" {
		t.Fatalf("3 portions at 50%% waste must require 600 g gross, got %+v", paltaShortage)
	}
}

func TestResolveAvailabilityAppliesRecipeCapacity(t *testing.T) {
	quota := 10
	cap := RecipeCapacity{MaxPortions: 3, LimitingIngredient: "Carne"}

	// Portions capped down by recipe stock.
	resolved := ResolveAvailability(AvailabilitySnapshot{
		Item:              AvailabilityItem{ProductID: "p1", QuantityControl: "portions", PortionQuantity: &quota, SoldQuantity: 2},
		ManualStatus:      "available",
		ScheduleAvailable: true,
		HasRecipe:         true,
		RecipeCapacity:    &cap,
	}, "2026-12-01")
	if resolved.Status != "low" || resolved.Source != "recipe" || resolved.Remaining == nil || *resolved.Remaining != 3 {
		t.Fatalf("unexpected portions+recipe availability: %+v", resolved)
	}
	if resolved.RecipeMaxPortions == nil || *resolved.RecipeMaxPortions != 3 || resolved.RecipeLimitingIngredient == nil || *resolved.RecipeLimitingIngredient != "Carne" {
		t.Fatalf("expected recipe metadata, got %+v", resolved)
	}

	// None (Sin control) uses recipe capacity directly.
	zeroCap := RecipeCapacity{MaxPortions: 0, LimitingIngredient: "Carne"}
	noneResolved := ResolveAvailability(AvailabilitySnapshot{
		Item:              AvailabilityItem{ProductID: "p2", QuantityControl: "none"},
		ManualStatus:      "available",
		ScheduleAvailable: true,
		HasRecipe:         true,
		RecipeCapacity:    &zeroCap,
	}, "2026-12-01")
	if noneResolved.Status != "sold_out" || noneResolved.Source != "recipe" || noneResolved.Remaining == nil || *noneResolved.Remaining != 0 {
		t.Fatalf("unexpected none+recipe availability: %+v", noneResolved)
	}

	// When no recipe capacity (module disabled or no recipe), behavior stays unchanged.
	plain := ResolveAvailability(AvailabilitySnapshot{
		Item:              AvailabilityItem{ProductID: "p3", QuantityControl: "none"},
		ManualStatus:      "available",
		ScheduleAvailable: true,
	}, "2026-12-01")
	if plain.Status != "available" || plain.Source != "always" || plain.Remaining != nil || plain.RecipeMaxPortions != nil {
		t.Fatalf("unexpected plain availability: %+v", plain)
	}
}
