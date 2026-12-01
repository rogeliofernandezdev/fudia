package domain

import (
	"strings"
	"testing"
)

func TestDeactivateBlockersExplainWhatToResolve(t *testing.T) {
	if got := DeactivateBlockers(ItemFacts{}); len(got) != 0 {
		t.Fatalf("empty article must deactivate: %v", got)
	}
	got := DeactivateBlockers(ItemFacts{UnitName: "Kilogramo", QuantityHere: 2.5, OpenOrdersHere: 2, Recipes: []ItemRecipeUse{{ProductName: "Ceviche"}, {ProductName: "Leche de tigre"}}})
	joined := strings.Join(got, " ")
	for _, want := range []string{"Quedan 2.5 kilogramos", "2 órdenes de compra", "Lo usan las recetas de Ceviche, Leche de tigre", "Quítalo de esas recetas"} {
		if !strings.Contains(joined, want) {
			t.Fatalf("missing %q in %q", want, joined)
		}
	}
}

func TestUnitChangeBlockers(t *testing.T) {
	target := UnitChangeTarget{Code: "und", Name: "Unidad", Countable: true, Exists: true}
	if got := UnitChangeBlockers(ItemFacts{Unit: "kg"}, UnitChangeTarget{}); len(got) != 1 {
		t.Fatalf("unknown unit: %v", got)
	}
	if got := UnitChangeBlockers(ItemFacts{Unit: "kg", Recipes: []ItemRecipeUse{{ProductName: "Pan", ConsumptionUnit: "kg"}}}, target); len(got) != 0 {
		t.Fatalf("recipe in own unit follows the correction: %v", got)
	}
	got := UnitChangeBlockers(ItemFacts{Unit: "kg", DraftOrdersAny: 1, InProgressOrdersAny: 2, FractionalAnyStock: true, Recipes: []ItemRecipeUse{{ProductName: "Pan", ConsumptionUnit: "g"}}}, target)
	joined := strings.Join(got, " ")
	for _, want := range []string{"Tiene 2 órdenes de compra en curso", "Está en 1 orden de compra en borrador", "Lo usa la receta de Pan en otra unidad. Cambia esa receta en Recetas primero", "decimales"} {
		if !strings.Contains(joined, want) {
			t.Fatalf("missing %q in %q", want, joined)
		}
	}
	if got := UnitChangeBlockers(ItemFacts{Unit: "kg", FractionalAnyStock: true}, UnitChangeTarget{Code: "g", Name: "Gramo", Exists: true}); len(got) != 0 {
		t.Fatalf("measurable unit accepts decimals: %v", got)
	}
	// Same measure with only a recipe (no history) gives an actionable recipe blocker.
	sameWithRecipe := UnitChangeBlockers(ItemFacts{Unit: "kg", UnitName: "Kilogramo", UnitFamily: "mass", Recipes: []ItemRecipeUse{{ProductName: "Aguadito de pollo", ConsumptionUnit: "g"}}}, UnitChangeTarget{Code: "g", Name: "Gramo", Family: "mass", Exists: true})
	if len(sameWithRecipe) != 1 || !strings.Contains(sameWithRecipe[0], "Aguadito de pollo") || !strings.Contains(sameWithRecipe[0], "Quítalo de esa receta en Recetas primero") {
		t.Fatalf("same measure with recipe only must give actionable recipe blocker: %v", sameWithRecipe)
	}
}

func TestUnitChangeHidesEveryPresentationButTheBase(t *testing.T) {
	got := HiddenByUnitChange([]ItemPresentation{
		{Name: "Unidad", UnitsPerPresentation: "1", IsBase: true},
		{Name: "Paquete", UnitsPerPresentation: "20"},
		{Name: "Bolsa", UnitsPerPresentation: "1"},
	}, "Kilogramo")
	if strings.Join(got, "|") != "Paquete · 20 kilogramos|Bolsa · 1 kilogramo" {
		t.Fatalf("hidden presentations: %q", got)
	}
	if got := HiddenByUnitChange([]ItemPresentation{{Name: "Unidad", UnitsPerPresentation: "1", IsBase: true}}, "Kilogramo"); len(got) != 0 {
		t.Fatalf("base presentation stays: %q", got)
	}
}

func TestQuantityLabelUsesSpanishPlural(t *testing.T) {
	for _, row := range []struct {
		quantity float64
		unit     string
		want     string
	}{{1, "kilogramo", "1 kilogramo"}, {19.01, "litro", "19.01 litros"}, {2, "unidad", "2 unidades"}, {0, "botella", "0 botellas"}} {
		if got := QuantityLabel(row.quantity, row.unit); got != row.want {
			t.Fatalf("QuantityLabel(%v,%q)=%q want %q", row.quantity, row.unit, got, row.want)
		}
	}
}

func TestUnitCorrectionWithinTheSameMeasureNeedsConversion(t *testing.T) {
	gram := UnitChangeTarget{Code: "g", Name: "Gramo", Family: "mass", Exists: true}
	used := ItemFacts{Unit: "kg", UnitName: "Kilogramo", UnitFamily: "mass", HasHistory: true}
	if got := strings.Join(UnitChangeBlockers(used, gram), " "); !strings.Contains(got, "Kilogramo y gramo miden lo mismo") {
		t.Fatalf("kg→g with history must be blocked: %q", got)
	}
	fresh := used
	fresh.HasHistory = false
	if got := UnitChangeBlockers(fresh, gram); len(got) != 0 {
		t.Fatalf("kg→g without history is free: %v", got)
	}
	bottle := UnitChangeTarget{Code: "botella", Name: "Botella", Family: "count", Countable: true, Exists: true}
	if got := UnitChangeBlockers(used, bottle); len(got) != 0 {
		t.Fatalf("kg→botella with history is a correction: %v", got)
	}
	milliliter := UnitChangeTarget{Code: "ml", Name: "Mililitro", Family: "volume", Exists: true}
	if got := UnitChangeBlockers(ItemFacts{Unit: "l", UnitName: "Litro", UnitFamily: "volume", HasHistory: true}, milliliter); len(got) != 1 {
		t.Fatalf("l→ml with history must be blocked: %v", got)
	}
}
