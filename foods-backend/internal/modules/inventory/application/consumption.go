package application

import (
	"context"
	"github.com/foods-platform/foods-backend/internal/modules/inventory/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
	"math"
	"sort"
	"strconv"
	"strings"
)

// StockWrites agrupa lo que el consumo de un pedido guarda al final, en una sola
// ida y vuelta y en este orden: porciones vendidas, saldos y movimientos de Kárdex.
type StockWrites struct {
	Portions  []PortionWrite
	Balances  []BalanceWrite
	Movements []Movement
}

type PortionWrite struct {
	ProductID    string
	BusinessDate string
	SoldQuantity int
}

type BalanceWrite struct {
	ItemID      string
	Quantity    float64
	AverageCost float64
}

// ApplyOrderQuantityDelta descuenta o devuelve porciones y stock de los productos
// del pedido. Bloquea primero los productos, luego todas sus porciones del día,
// sus artículos de inventario y sus saldos, cada grupo en una consulta ordenada
// por id; valida producto por producto en orden de id, con los mismos mensajes que
// el ciclo anterior, y guarda todo junto al final.
func (a *Stock) ApplyOrderQuantityDelta(ctx context.Context, s scope, orderID string, delta map[string]float64, movementType string) error {
	if len(delta) == 0 {
		return nil
	}
	var businessDate string
	if err := func() error { var err error; businessDate, err = a.repo.OrderBusinessDate(ctx, s, orderID); return err }(); err != nil {
		return stockFailure(apperror.Unavailable, "quantity_unavailable", "No pudimos determinar la fecha operativa del pedido.")
	}

	productIDs := make([]string, 0, len(delta))
	for id := range delta {
		productIDs = append(productIDs, id)
	}
	sort.Strings(productIDs)
	locked, err := a.repo.LockQuantityProducts(ctx, s, productIDs)
	if err != nil {
		return stockFailure(apperror.Unavailable, "quantity_unavailable", "No pudimos validar la cantidad del producto.")
	}

	batchProducts := map[string]bool{}
	var positiveBatchIDs, negativeBatchIDs []string
	if a.batches != nil {
		if enabled, err := a.recipesEnabled(ctx, s); err != nil {
			return stockFailure(apperror.Unavailable, "quantity_unavailable", "No pudimos validar las recetas de los productos.")
		} else if enabled {
			activeRecipes, err := a.activeConsumptionRecipes(ctx, s, productIDs)
			if err != nil {
				return stockFailure(apperror.Unavailable, "quantity_unavailable", "No pudimos validar el modo de preparación de los productos.")
			}
			for _, productID := range productIDs {
				if rec, ok := activeRecipes[productID]; ok && rec.ConsumptionMode == domain.RecipeConsumptionBatch {
					batchProducts[productID] = true
					if delta[productID] > 0 {
						positiveBatchIDs = append(positiveBatchIDs, productID)
					} else if delta[productID] < 0 {
						negativeBatchIDs = append(negativeBatchIDs, productID)
					}
				}
			}
		}
	}

	var openBatches map[string][]domain.KitchenBatchLock
	if len(positiveBatchIDs) > 0 {
		openBatches, err = a.batches.LockOpenBatchesForProducts(ctx, s, positiveBatchIDs)
		if err != nil {
			return stockFailure(apperror.Unavailable, "quantity_unavailable", "No pudimos validar los lotes abiertos del local.")
		}
	}
	var allocatedBatches map[string][]domain.KitchenBatchLock
	var orderAllocations map[string][]domain.BatchOrderAllocation
	if len(negativeBatchIDs) > 0 {
		allocatedBatches, orderAllocations, err = a.batches.LockOrderAllocatedBatches(ctx, s, orderID, negativeBatchIDs)
		if err != nil {
			return stockFailure(apperror.Unavailable, "quantity_unavailable", "No pudimos reconciliar los lotes del pedido.")
		}
	}

	var portionIDs, inventoryIDs []string
	for _, productID := range productIDs {
		if batchProducts[productID] {
			continue
		}
		product, ok := locked[productID]
		if !ok {
			continue
		}
		switch product.Control {
		case "portions":
			portionIDs = append(portionIDs, productID)
		case "inventory":
			inventoryIDs = append(inventoryIDs, productID)
		}
	}
	portions, err := a.repo.LockPortionsFor(ctx, s, portionIDs, businessDate)
	if err != nil {
		return stockFailure(apperror.Unavailable, "quantity_unavailable", "No pudimos validar las porciones disponibles.")
	}
	items, err := a.repo.LockProductInventories(ctx, s, inventoryIDs)
	if err != nil {
		return stockFailure(apperror.Unavailable, "quantity_unavailable", "No pudimos validar el inventario del producto.")
	}
	itemIDs := make([]string, 0, len(items))
	for _, itemID := range items {
		itemIDs = append(itemIDs, itemID)
	}
	sort.Strings(itemIDs)
	balances, err := a.repo.LockBalances(ctx, s, itemIDs)
	if err != nil {
		return stockFailure(apperror.Unavailable, "quantity_unavailable", "No pudimos bloquear el saldo del producto.")
	}

	writes := StockWrites{}
	for _, productID := range productIDs {
		change := delta[productID]
		product, ok := locked[productID]
		if !ok {
			return stockFailure(apperror.Conflict, "product_unavailable", "Un producto del pedido ya no existe.")
		}
		name, control := product.Name, product.Control

		if batchProducts[productID] {
			if math.Abs(change-math.Round(change)) > 0.000001 {
				return stockFailure(apperror.Invalid, "invalid_portion_quantity", name+" solo se vende por porciones enteras.")
			}
			step := int(math.Round(change))
			if step > 0 {
				list := openBatches[productID]
				avail := 0
				for _, b := range list {
					avail += b.RemainingPortions
				}
				if avail < step {
					return stockFailure(apperror.Conflict, "insufficient_batch_portions", "Solo quedan "+strconv.Itoa(avail)+" porciones preparadas de "+name+". Registra un nuevo lote en Preparaciones.")
				}
				remToTake := step
				for i := range list {
					if remToTake <= 0 {
						break
					}
					if list[i].RemainingPortions <= 0 {
						continue
					}
					take := remToTake
					if take > list[i].RemainingPortions {
						take = list[i].RemainingPortions
					}
					nextSold := list[i].SoldPortions + take
					nextRemaining := list[i].RemainingPortions - take
					nextStatus := list[i].Status
					if nextRemaining == 0 {
						nextStatus = domain.KitchenBatchClosed
					}
					if err := a.batches.UpdateBatchSoldPortions(ctx, s, list[i].ID, nextSold, nextStatus); err != nil {
						return stockFailure(apperror.Unavailable, "quantity_unavailable", "No pudimos descontar las porciones del lote.")
					}
					if err := a.batches.RecordBatchAllocation(ctx, s, orderID, productID, list[i].ID, take, list[i].UnitCost); err != nil {
						return stockFailure(apperror.Unavailable, "quantity_unavailable", "No pudimos registrar el consumo del lote.")
					}
					remToTake -= take
				}
			} else if step < 0 {
				toReturn := -step
				batchMap := map[string]domain.KitchenBatchLock{}
				for _, b := range allocatedBatches[productID] {
					batchMap[b.ID] = b
				}
				for _, alloc := range orderAllocations[productID] {
					if toReturn <= 0 {
						break
					}
					b, ok := batchMap[alloc.BatchID]
					if !ok || b.Status == domain.KitchenBatchVoided {
						continue
					}
					// No reabrir un lote cerrado manualmente con merma, consumo de personal o traslado.
					if b.Status == domain.KitchenBatchClosed && (b.WastePortions > 0 || b.StaffPortions > 0 || b.CarriedOverPortions > 0) {
						continue
					}
					giveBack := toReturn
					if giveBack > alloc.Quantity {
						giveBack = alloc.Quantity
					}
					if giveBack > b.SoldPortions {
						giveBack = b.SoldPortions
					}
					if giveBack <= 0 {
						continue
					}
					nextSold := b.SoldPortions - giveBack
					if err := a.batches.UpdateBatchSoldPortions(ctx, s, b.ID, nextSold, domain.KitchenBatchOpen); err != nil {
						return stockFailure(apperror.Unavailable, "quantity_unavailable", "No pudimos devolver las porciones al lote.")
					}
					if err := a.batches.RecordBatchAllocation(ctx, s, orderID, productID, b.ID, -giveBack, b.UnitCost); err != nil {
						return stockFailure(apperror.Unavailable, "quantity_unavailable", "No pudimos registrar la devolución al lote.")
					}
					toReturn -= giveBack
				}
			}
			continue
		}

		switch control {
		case "none":
			continue
		case "portions":
			if math.Abs(change-math.Round(change)) > 0.000001 {
				return stockFailure(apperror.Invalid, "invalid_portion_quantity", name+" solo se vende por porciones enteras.")
			}
			portion, found := portions[productID]
			if !found {
				return stockFailure(apperror.Conflict, "portions_unavailable", name+" no tiene porciones cargadas para este día.")
			}
			step := int(math.Round(change))
			nextSold := portion.SoldQuantity + step
			if step > 0 && portion.ManualStatus == "sold_out" {
				return stockFailure(apperror.Conflict, "insufficient_portions", name+" está agotado por hoy.")
			}
			if step > 0 && (portion.PortionQuantity == nil || nextSold > *portion.PortionQuantity) {
				left := 0
				if portion.PortionQuantity != nil && *portion.PortionQuantity > portion.SoldQuantity {
					left = *portion.PortionQuantity - portion.SoldQuantity
				}
				return stockFailure(apperror.Conflict, "insufficient_portions", "La cantidad excede las existencias: solo quedan "+strconv.Itoa(left)+" porciones de "+name+".")
			}
			if nextSold < 0 {
				return stockFailure(apperror.Unavailable, "quantity_inconsistent", "No pudimos reconciliar las porciones del pedido.")
			}
			writes.Portions = append(writes.Portions, PortionWrite{ProductID: productID, BusinessDate: businessDate, SoldQuantity: nextSold})
		case "inventory":
			inventoryItemID, found := items[productID]
			if !found {
				return stockFailure(apperror.Conflict, "inventory_not_linked", name+" todavía no tiene inventario registrado.")
			}
			current, found := balances[inventoryItemID]
			if !found {
				return stockFailure(apperror.Unavailable, "quantity_unavailable", "No pudimos bloquear el saldo del producto.")
			}
			balance, averageCost := current.Quantity, current.AverageUnitCost
			balanceDelta := -change
			nextBalance := balance + balanceDelta
			if nextBalance < -0.000001 {
				left := strconv.FormatFloat(math.Max(0, balance), 'f', -1, 64)
				return stockFailure(apperror.Conflict, "insufficient_stock", "La cantidad excede las existencias: solo quedan "+left+" unidades de "+name+".")
			}
			if nextBalance < 0 {
				nextBalance = 0
			}
			writes.Balances = append(writes.Balances, BalanceWrite{ItemID: inventoryItemID, Quantity: nextBalance, AverageCost: averageCost})
			if math.Abs(balanceDelta) > 0.000001 {
				productRef := productID
				movement := valuedMovement(&productRef, inventoryItemID, movementType, balanceDelta, nextBalance, averageCost, averageCost, "order", orderID, orderMovementNote(movementType))
				movement.SourceLine = domain.TransactionSourceLine
				writes.Movements = append(writes.Movements, movement)
			}
		default:
			return stockFailure(apperror.Unavailable, "quantity_control_invalid", "El producto tiene un control de cantidad inválido.")
		}
	}
	if err := a.repo.ApplyStockWrites(ctx, s, writes); err != nil {
		return stockFailure(apperror.Unavailable, "quantity_unavailable", "No pudimos actualizar el stock del producto.")
	}
	return nil
}

// orderMovementNote describes an order movement; the Kárdex shows the order code
// from source_id, so the note never repeats the raw identifier.
func orderMovementNote(movementType string) string {
	switch movementType {
	case "sale_reversal":
		return "Reversa de venta"
	case "sale_adjustment":
		return "Ajuste por edición del pedido"
	default:
		return "Salida automática por venta"
	}
}

type recipeAccessKey struct {
	stock *Stock
	scope scope
}

func (a *Stock) recipesEnabled(ctx context.Context, s scope) (bool, error) {
	// Quantity consumption, recipe consumption and cost capture share this
	// immutable decision in the same transaction, never across requests/tenants.
	return unitofwork.Memoize(ctx, recipeAccessKey{a, s}, func() (bool, error) {
		if a.access != nil {
			modules, err := a.access.ActiveModules(ctx, s.OrganizationID)
			if err != nil {
				return false, err
			}
			return modules["recetas"] && modules["inventario"], nil
		}
		recipes, inventory, err := a.repo.RecipeModules(ctx, s)
		if err != nil {
			return false, err
		}
		return recipes && inventory, nil
	})
}
func (a *Stock) DesiredRecipeUsage(ctx context.Context, s scope, products map[string]float64) (map[string]float64, error) {
	enabled, err := a.recipesEnabled(ctx, s)
	if err != nil {
		return nil, err
	}
	out := map[string]float64{}
	if !enabled {
		return out, nil
	}
	ids := make([]string, 0, len(products))
	for id := range products {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	active, err := a.activeConsumptionRecipes(ctx, s, ids)
	if err != nil {
		return nil, err
	}
	recipeIDs := make([]string, 0, len(active))
	for _, id := range ids {
		if recipe, ok := active[id]; ok && recipe.ConsumptionMode != domain.RecipeConsumptionBatch {
			recipeIDs = append(recipeIDs, recipe.ID)
		}
	}
	// Los insumos de todas las recetas en una consulta (antes, una por producto).
	ingredients, err := a.repo.RecipeIngredientsFor(ctx, s, recipeIDs)
	if err != nil {
		return nil, err
	}
	for _, id := range ids {
		recipe, ok := active[id]
		if !ok || recipe.ConsumptionMode == domain.RecipeConsumptionBatch {
			continue
		}
		yield := recipe.Yield
		for _, x := range ingredients[recipe.ID] {
			yieldFactor := 1 - x.WastePercent/100
			if yieldFactor <= 0 {
				return nil, stockFailure(apperror.Invalid, "invalid_recipe_waste", "La merma de la receta debe ser menor a 100%.")
			}
			// Merma estándar por rendimiento: bruto = neto / (1 - merma/100).
			need := products[id] / yield * x.Quantity / yieldFactor
			out[x.ItemID] += need
		}
	}
	for id, quantity := range out {
		out[id] = domain.RoundStockQuantity(quantity)
	}
	return out, nil
}

type consumptionRecipesKey struct {
	stock    *Stock
	scope    scope
	products string
}

// Quantity and ingredient consumption read the same immutable recipe snapshot
// after locking their products. Reuse only an identical set in this transaction.
func (a *Stock) activeConsumptionRecipes(ctx context.Context, s scope, ids []string) (map[string]domain.ActiveRecipe, error) {
	return unitofwork.Memoize(ctx, consumptionRecipesKey{a, s, strings.Join(ids, ",")}, func() (map[string]domain.ActiveRecipe, error) {
		return a.repo.ActiveRecipes(ctx, s, ids)
	})
}
func (a *Stock) NetRecipeUsage(ctx context.Context, s scope, orderID string) (map[string]float64, error) {
	return a.repo.NetRecipeUsage(ctx, s, orderID)
}

// ApplyRecipeUsageDelta consume o devuelve los insumos de receta del pedido:
// bloquea todos sus saldos en una consulta ordenada por id, valida insumo por
// insumo en ese orden y guarda saldos y Kárdex en una sola ida y vuelta.
func (a *Stock) ApplyRecipeUsageDelta(ctx context.Context, s scope, orderID string, delta map[string]float64) error {
	ids := make([]string, 0, len(delta))
	for id := range delta {
		if domain.RoundStockQuantity(delta[id]) != 0 {
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 {
		return nil
	}
	sort.Strings(ids)
	balances, err := a.repo.LockBalances(ctx, s, ids)
	if err != nil {
		return stockFailure(apperror.Unavailable, "recipe_inventory_unavailable", "No pudimos validar el stock de receta.")
	}
	writes := StockWrites{}
	for _, itemID := range ids {
		change := domain.RoundStockQuantity(delta[itemID])
		bal, ok := balances[itemID]
		if !ok {
			return stockFailure(apperror.Conflict, "recipe_item_unavailable", "Un insumo de receta ya no está disponible.")
		}
		if change > bal.Quantity+1e-9 {
			return stockFailure(apperror.Conflict, "insufficient_recipe_stock", "No hay stock suficiente de "+bal.Name+" para preparar el pedido.")
		}
		after := domain.RoundStockQuantity(bal.Quantity - change)
		writes.Balances = append(writes.Balances, BalanceWrite{ItemID: itemID, Quantity: after, AverageCost: bal.AverageUnitCost})
		movement := "recipe_consumption"
		note := "Consumo automático por receta"
		if change < 0 {
			movement = "recipe_reversal"
			note = "Reversa de consumo por receta"
		}
		recorded := valuedMovement(bal.ProductID, itemID, movement, -change, after, bal.AverageUnitCost, bal.AverageUnitCost, "order", orderID, note)
		recorded.SourceLine = domain.TransactionSourceLine
		writes.Movements = append(writes.Movements, recorded)
	}
	if err := a.repo.ApplyStockWrites(ctx, s, writes); err != nil {
		return stockFailure(apperror.Unavailable, "recipe_inventory_unavailable", "No pudimos registrar el Kárdex de receta.")
	}
	return nil
}
