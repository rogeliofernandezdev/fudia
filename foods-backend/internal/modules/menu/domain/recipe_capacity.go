package domain

import (
	"math"
	"math/big"
	"strconv"
	"strings"
)

// RecipeCapacityIngredient describe un insumo de receta con su existencia actual
// en el local, expresada en la unidad base de inventario.
type RecipeCapacityIngredient struct {
	InventoryItemID   string
	Name              string
	Unit              string
	ConsumptionUnit   string
	ConsumptionFactor string
	Quantity          string
	WastePercent      string
	AvailableStock    string
}

// RecipeCapacity resume cuántas porciones enteras alcanzan con las existencias
// actuales del local y qué insumo establece el límite más bajo.
type RecipeCapacity struct {
	MaxPortions        int
	LimitingIngredient string
}

// RecipeStockShortage detalla el insumo que impide cubrir las porciones
// solicitadas, en la unidad elegida en la receta cuando existe conversión.
type RecipeStockShortage struct {
	IngredientName string
	MaxPortions    int
	Required       string
	Available      string
	Unit           string
}

// EvaluateRecipeCapacity calcula de forma exacta cuántas porciones enteras de un
// plato se pueden preparar con las existencias actuales de sus insumos.
func EvaluateRecipeCapacity(yield string, items []RecipeCapacityIngredient) (RecipeCapacity, bool) {
	yieldRat, ok := parsePositiveRat(yield)
	if !ok || len(items) == 0 {
		return RecipeCapacity{}, false
	}
	hasBound := false
	result := RecipeCapacity{}
	for _, item := range items {
		needOne, valid := perPortionBaseRat(yieldRat, item.Quantity, item.WastePercent)
		if !valid {
			continue
		}
		stockRat := parseNonNegativeRat(item.AvailableStock)
		portions := maxWholePortions(stockRat, needOne)
		if !hasBound || portions < result.MaxPortions {
			hasBound = true
			result.MaxPortions = portions
			result.LimitingIngredient = item.Name
		}
	}
	return result, hasBound
}

// CheckRecipeStockForPortions valida si las existencias actuales alcanzan para
// preparar pendingPortions porciones pendientes. Devuelve el insumo más
// restrictivo cuando el stock no cubre la cantidad solicitada.
func CheckRecipeStockForPortions(pendingPortions int, yield string, items []RecipeCapacityIngredient) *RecipeStockShortage {
	if pendingPortions <= 0 || len(items) == 0 {
		return nil
	}
	yieldRat, ok := parsePositiveRat(yield)
	if !ok {
		return nil
	}
	portionsRat := big.NewRat(int64(pendingPortions), 1)
	var worst *RecipeStockShortage
	for _, item := range items {
		needOne, valid := perPortionBaseRat(yieldRat, item.Quantity, item.WastePercent)
		if !valid {
			continue
		}
		needTotal := new(big.Rat).Mul(needOne, portionsRat)
		needRounded := roundRatScale(needTotal, 6)
		stockRat := parseNonNegativeRat(item.AvailableStock)
		if needRounded.Cmp(stockRat) <= 0 {
			continue
		}
		possible := maxWholePortions(stockRat, needOne)
		if worst == nil || possible < worst.MaxPortions {
			unit, required, available := formatDisplayQuantities(item, needTotal, stockRat)
			worst = &RecipeStockShortage{
				IngredientName: item.Name,
				MaxPortions:    possible,
				Required:       required,
				Available:      available,
				Unit:           unit,
			}
		}
	}
	return worst
}

// FormatAvailabilityRecipeShortage construye el mensaje de conflicto al fijar o
// aumentar el cupo diario de un plato cuya receta supera el stock actual.
func FormatAvailabilityRecipeShortage(pendingPortions, soldQuantity int, shortage RecipeStockShortage) string {
	portionsLabel := strconv.Itoa(pendingPortions) + " " + portionWord(pendingPortions)
	if shortage.MaxPortions == 0 {
		return "No hay stock suficiente de " + shortage.IngredientName + " para " + portionsLabel + " pendientes: necesitas " + shortage.Required + " " + shortage.Unit + " y hay " + shortage.Available + " " + shortage.Unit + " disponibles. Registra una entrada en Inventario."
	}
	if soldQuantity > 0 {
		maxTotal := soldQuantity + shortage.MaxPortions
		return "No hay stock suficiente de " + shortage.IngredientName + " para " + portionsLabel + " pendientes: necesitas " + shortage.Required + " " + shortage.Unit + " y hay " + shortage.Available + " " + shortage.Unit + " disponibles (alcanza hasta " + strconv.Itoa(shortage.MaxPortions) + " más; cupo máximo hoy: " + strconv.Itoa(maxTotal) + ")."
	}
	return "No hay stock suficiente de " + shortage.IngredientName + " para " + portionsLabel + ": necesitas " + shortage.Required + " " + shortage.Unit + " y hay " + shortage.Available + " " + shortage.Unit + " disponibles (alcanza hasta " + strconv.Itoa(shortage.MaxPortions) + ")."
}

// FormatSaveRecipeShortage construye el mensaje de conflicto al guardar o activar
// una receta en un plato que ya tiene porciones pendientes hoy por encima del stock.
func FormatSaveRecipeShortage(productName string, pendingPortions int, shortage RecipeStockShortage) string {
	portionsLabel := strconv.Itoa(pendingPortions) + " " + portionWord(pendingPortions)
	if shortage.MaxPortions == 0 {
		return "El plato " + productName + " tiene " + portionsLabel + " pendientes hoy, pero el stock actual de " + shortage.IngredientName + " (" + shortage.Available + " " + shortage.Unit + ") no alcanza (necesitas " + shortage.Required + " " + shortage.Unit + "). Ajusta el cupo en Disponibilidad o registra stock en Inventario."
	}
	return "El plato " + productName + " tiene " + portionsLabel + " pendientes hoy, pero el stock actual de " + shortage.IngredientName + " (" + shortage.Available + " " + shortage.Unit + ") solo alcanza para " + strconv.Itoa(shortage.MaxPortions) + " (necesitas " + shortage.Required + " " + shortage.Unit + "). Ajusta el cupo en Disponibilidad o registra stock en Inventario."
}

func portionWord(n int) string {
	if n == 1 {
		return "porción"
	}
	return "porciones"
}

func perPortionBaseRat(yieldRat *big.Rat, quantity, wastePercent string) (*big.Rat, bool) {
	qtyRat, ok := parsePositiveRat(quantity)
	if !ok {
		return nil, false
	}
	wasteRat := parseNonNegativeRat(wastePercent)
	hundred := big.NewRat(100, 1)
	if wasteRat.Cmp(hundred) >= 0 {
		return nil, false
	}
	// Merma estándar por rendimiento: bruto = neto / (1 - merma/100).
	netYield := new(big.Rat).Sub(big.NewRat(1, 1), new(big.Rat).Quo(wasteRat, hundred))
	perPortion := new(big.Rat).Quo(qtyRat, yieldRat)
	perPortion.Quo(perPortion, netYield)
	if perPortion.Sign() <= 0 {
		return nil, false
	}
	return perPortion, true
}

func maxWholePortions(stockRat, needOne *big.Rat) int {
	if stockRat.Sign() <= 0 || needOne.Sign() <= 0 {
		return 0
	}
	quot := new(big.Rat).Quo(stockRat, needOne)
	whole := new(big.Int).Quo(quot.Num(), quot.Denom())
	if !whole.IsInt64() || whole.Int64() > math.MaxInt32 {
		return math.MaxInt32
	}
	return int(whole.Int64())
}

func formatDisplayQuantities(item RecipeCapacityIngredient, needBase, stockBase *big.Rat) (string, string, string) {
	unit := strings.TrimSpace(item.Unit)
	req := needBase
	avail := stockBase
	consumptionUnit := strings.TrimSpace(item.ConsumptionUnit)
	if consumptionUnit != "" {
		if factorRat, ok := parsePositiveRat(item.ConsumptionFactor); ok {
			unit = consumptionUnit
			req = new(big.Rat).Quo(needBase, factorRat)
			avail = new(big.Rat).Quo(stockBase, factorRat)
		}
	}
	return unit, formatRatTrimmed(req, 3), formatRatTrimmed(avail, 3)
}

func parsePositiveRat(raw string) (*big.Rat, bool) {
	r, ok := new(big.Rat).SetString(strings.TrimSpace(raw))
	if !ok || r.Sign() <= 0 {
		return nil, false
	}
	return r, true
}

func parseNonNegativeRat(raw string) *big.Rat {
	r, ok := new(big.Rat).SetString(strings.TrimSpace(raw))
	if !ok || r.Sign() < 0 {
		return big.NewRat(0, 1)
	}
	return r
}

func roundRatScale(r *big.Rat, scale int) *big.Rat {
	if r == nil || r.Sign() == 0 {
		return big.NewRat(0, 1)
	}
	pow := new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(scale)), nil)
	scaled := new(big.Rat).Mul(r, new(big.Rat).SetInt(pow))
	num := new(big.Int).Set(scaled.Num())
	den := scaled.Denom()
	neg := num.Sign() < 0
	if neg {
		num.Neg(num)
	}
	q, rem := new(big.Int).QuoRem(num, den, new(big.Int))
	rem.Lsh(rem, 1)
	if rem.Cmp(den) >= 0 {
		q.Add(q, big.NewInt(1))
	}
	if neg {
		q.Neg(q)
	}
	return new(big.Rat).SetFrac(q, pow)
}

func formatRatTrimmed(r *big.Rat, maxScale int) string {
	if r == nil || r.Sign() == 0 {
		return "0"
	}
	rounded := roundRatScale(r, maxScale)
	if rounded.Sign() == 0 && r.Sign() > 0 {
		rounded = roundRatScale(r, 6)
		maxScale = 6
	}
	s := rounded.FloatString(maxScale)
	if strings.Contains(s, ".") {
		s = strings.TrimRight(s, "0")
		s = strings.TrimRight(s, ".")
	}
	if s == "" || s == "-0" {
		return "0"
	}
	return s
}
