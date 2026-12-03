package application

import (
	"context"
	"errors"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/foods-platform/foods-backend/internal/modules/inventory/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
)

type PreparationsFilter struct {
	Status    string
	ProductID string
	From      string
	To        string
	Page      int
	Size      int
}

type KitchenBatchesPage struct {
	Items    []domain.KitchenBatchView `json:"items"`
	Summary  domain.KitchenBatchSummary `json:"summary"`
	Total    int                        `json:"total"`
	Page     int                        `json:"page"`
	PageSize int                        `json:"pageSize"`
}

type BatchProductionMovement struct {
	InventoryItemID string
	ProductID       *string
	Quantity        float64
	UnitCost        float64
}

type PreparationsRepository interface {
	LocationBusinessDate(ctx context.Context, s scope) (string, error)
	BatchRecipes(ctx context.Context, s scope) ([]domain.KitchenBatchRecipeOption, error)
	ListKitchenBatches(ctx context.Context, s scope, f PreparationsFilter, today string) (KitchenBatchesPage, error)
	GetKitchenBatch(ctx context.Context, s scope, batchID, today string) (domain.KitchenBatchView, error)
	LockBatchRecipe(ctx context.Context, s scope, productID string) (recipeID, productName string, yield float64, mode string, err error)
	CreateKitchenBatch(ctx context.Context, s scope, productID, recipeID, businessDate string, portions int, totalCost, unitCost float64, sourceBatchID *string, note string) (string, error)
	LockKitchenBatch(ctx context.Context, s scope, batchID string) (domain.KitchenBatchLock, error)
	CloseKitchenBatch(ctx context.Context, s scope, batchID string, waste, staff, carriedOver int, closeNote string) error
	VoidKitchenBatch(ctx context.Context, s scope, batchID string) error
	BatchProductionMovements(ctx context.Context, s scope, batchID string) ([]BatchProductionMovement, error)

	// FIFO order integration
	LockOpenBatchesForProducts(ctx context.Context, s scope, productIDs []string) (map[string][]domain.KitchenBatchLock, error)
	LockOrderAllocatedBatches(ctx context.Context, s scope, orderID string, productIDs []string) (map[string][]domain.KitchenBatchLock, map[string][]domain.BatchOrderAllocation, error)
	UpdateBatchSoldPortions(ctx context.Context, s scope, batchID string, soldPortions int, status string) error
	RecordBatchAllocation(ctx context.Context, s scope, orderID, productID, batchID string, quantity int, unitCost float64) error
}

func (a *Stock) WithPreparations(repo PreparationsRepository) *Stock {
	a.batches = repo
	return a
}

func (a *Stock) checkPreparationsEnabled(ctx context.Context, s scope) error {
	enabled, err := a.recipesEnabled(ctx, s)
	if err != nil {
		return stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos validar los módulos de recetas e inventario.")
	}
	if !enabled {
		return stockFailure(apperror.Forbidden, "module_disabled", "Habilita Recetas e Inventario para usar Preparaciones.")
	}
	if a.batches == nil {
		return stockFailure(apperror.Unavailable, "preparations_unavailable", "Preparaciones no está disponible en este momento.")
	}
	return nil
}

func (a *Stock) PreparationRecipes(ctx context.Context, s scope) ([]domain.KitchenBatchRecipeOption, error) {
	if err := a.checkPreparationsEnabled(ctx, s); err != nil {
		return nil, err
	}
	items, err := a.batches.BatchRecipes(ctx, s)
	if err != nil {
		return nil, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos cargar las recetas por lote.")
	}
	return items, nil
}

func (a *Stock) ListPreparations(ctx context.Context, s scope, f PreparationsFilter) (KitchenBatchesPage, error) {
	var out KitchenBatchesPage
	if err := a.checkPreparationsEnabled(ctx, s); err != nil {
		return out, err
	}
	if f.Page < 1 {
		f.Page = 1
	}
	if f.Size < 1 || f.Size > 100 {
		f.Size = 20
	}
	switch strings.TrimSpace(f.Status) {
	case "", "open", "closed", "voided", "all":
	default:
		return out, stockFailure(apperror.Invalid, "invalid_preparation_filter", "El estado del filtro no es válido.")
	}
	if f.From != "" {
		if _, err := time.Parse("2006-01-02", f.From); err != nil {
			return out, stockFailure(apperror.Invalid, "invalid_preparation_filter", "La fecha inicial debe tener formato AAAA-MM-DD.")
		}
	}
	if f.To != "" {
		if _, err := time.Parse("2006-01-02", f.To); err != nil {
			return out, stockFailure(apperror.Invalid, "invalid_preparation_filter", "La fecha final debe tener formato AAAA-MM-DD.")
		}
	}
	today, err := a.batches.LocationBusinessDate(ctx, s)
	if err != nil {
		return out, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos determinar la fecha operativa del local.")
	}
	out, err = a.batches.ListKitchenBatches(ctx, s, f, today)
	if err != nil {
		return out, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos cargar las preparaciones del local.")
	}
	return out, nil
}

func (a *Stock) CreatePreparation(ctx context.Context, s scope, in domain.KitchenBatchCreateInput) (domain.KitchenBatchView, error) {
	var out domain.KitchenBatchView
	if err := a.checkPreparationsEnabled(ctx, s); err != nil {
		return out, err
	}
	in.ProductID = strings.TrimSpace(in.ProductID)
	in.Note = strings.TrimSpace(in.Note)
	if in.ProductID == "" || in.Portions < 1 || in.Portions > 100000 || len([]rune(in.Note)) > 240 {
		return out, stockFailure(apperror.Invalid, "invalid_preparation", "Selecciona un plato y una cantidad entera mayor a 0.")
	}

	tx, err := a.work.Begin(ctx, unitofwork.Options{})
	if err != nil {
		return out, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos iniciar el registro del lote.")
	}
	defer tx.Rollback(ctx)

	today, err := a.batches.LocationBusinessDate(tx.Context(), s)
	if err != nil {
		return out, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos determinar la fecha operativa del local.")
	}

	recipeID, productName, yield, mode, err := a.batches.LockBatchRecipe(tx.Context(), s, in.ProductID)
	if errors.Is(err, ErrNotFound) {
		return out, stockFailure(apperror.NotFound, "recipe_not_found", "El plato no tiene una receta activa.")
	}
	if err != nil {
		return out, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos validar la receta del plato.")
	}
	if mode != domain.RecipeConsumptionBatch {
		return out, stockFailure(apperror.Conflict, "recipe_not_batch_mode", productName+" está configurado para descontar insumos al vender. Activa el modo «Por lote preparado» en Recetas.")
	}

	ingredientsByRecipe, err := a.repo.RecipeIngredientsFor(tx.Context(), s, []string{recipeID})
	if err != nil {
		return out, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos cargar los insumos de la receta.")
	}
	ingredients := ingredientsByRecipe[recipeID]
	if len(ingredients) == 0 {
		return out, stockFailure(apperror.Conflict, "recipe_without_ingredients", "La receta no tiene insumos configurados.")
	}

	usage := map[string]float64{}
	itemIDs := make([]string, 0, len(ingredients))
	for _, ing := range ingredients {
		yieldFactor := 1 - ing.WastePercent/100
		if yieldFactor <= 0 {
			return out, stockFailure(apperror.Invalid, "invalid_recipe_waste", "La merma de la receta debe ser menor a 100%.")
		}
		need := domain.RoundStockQuantity(float64(in.Portions) / yield * ing.Quantity / yieldFactor)
		if need <= 0 {
			continue
		}
		if _, exists := usage[ing.ItemID]; !exists {
			itemIDs = append(itemIDs, ing.ItemID)
		}
		usage[ing.ItemID] = domain.RoundStockQuantity(usage[ing.ItemID] + need)
	}
	sort.Strings(itemIDs)

	balances, err := a.repo.LockBalances(tx.Context(), s, itemIDs)
	if err != nil {
		return out, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos validar el stock de insumos.")
	}

	writes := StockWrites{}
	var totalCost float64
	for _, itemID := range itemIDs {
		need := usage[itemID]
		bal, ok := balances[itemID]
		if !ok {
			return out, stockFailure(apperror.Conflict, "recipe_item_unavailable", "Un insumo de la receta ya no está activo en el inventario.")
		}
		if need > bal.Quantity+1e-9 {
			return out, stockFailure(apperror.Conflict, "insufficient_recipe_stock", "No hay stock suficiente de "+bal.Name+" para preparar "+strconv.Itoa(in.Portions)+" porciones de "+productName+".")
		}
		after := domain.RoundStockQuantity(bal.Quantity - need)
		if after < 0 {
			after = 0
		}
		writes.Balances = append(writes.Balances, BalanceWrite{ItemID: itemID, Quantity: after, AverageCost: bal.AverageUnitCost})
		totalCost += need * bal.AverageUnitCost
	}
	totalCost = math.Round(totalCost*10000) / 10000
	unitCost := math.Round((totalCost/float64(in.Portions))*10000) / 10000

	batchID, err := a.batches.CreateKitchenBatch(tx.Context(), s, in.ProductID, recipeID, today, in.Portions, totalCost, unitCost, nil, in.Note)
	if err != nil {
		return out, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos guardar el lote de preparación.")
	}

	note := "Lote · " + productName
	if in.Note != "" {
		note = note + " — " + in.Note
	}
	for _, itemID := range itemIDs {
		need := usage[itemID]
		bal := balances[itemID]
		after := domain.RoundStockQuantity(bal.Quantity - need)
		if after < 0 {
			after = 0
		}
		m := valuedMovement(bal.ProductID, itemID, "production", -need, after, bal.AverageUnitCost, bal.AverageUnitCost, "kitchen_batch", batchID, note)
		m.SourceLine = domain.TransactionSourceLine
		writes.Movements = append(writes.Movements, m)
	}
	if err := a.repo.ApplyStockWrites(tx.Context(), s, writes); err != nil {
		return out, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos descontar los insumos en el Kárdex.")
	}
	_ = a.audit.Record(tx.Context(), s, "kitchen_batch.created", "kitchen_batch", batchID)
	out, err = a.batches.GetKitchenBatch(tx.Context(), s, batchID, today)
	if err != nil {
		return out, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos cargar el lote creado.")
	}
	if err := tx.Commit(ctx); err != nil {
		return out, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos confirmar el registro del lote.")
	}
	return out, nil
}

func (a *Stock) ClosePreparation(ctx context.Context, s scope, batchID string, in domain.KitchenBatchCloseInput) (domain.KitchenBatchView, error) {
	var out domain.KitchenBatchView
	if err := a.checkPreparationsEnabled(ctx, s); err != nil {
		return out, err
	}
	in.Note = strings.TrimSpace(in.Note)
	if in.WastePortions < 0 || in.StaffPortions < 0 || in.CarryOverPortions < 0 || len([]rune(in.Note)) > 240 {
		return out, stockFailure(apperror.Invalid, "invalid_preparation_close", "Las cantidades de cierre deben ser cero o mayores.")
	}

	tx, err := a.work.Begin(ctx, unitofwork.Options{})
	if err != nil {
		return out, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos iniciar el cierre del lote.")
	}
	defer tx.Rollback(ctx)

	today, err := a.batches.LocationBusinessDate(tx.Context(), s)
	if err != nil {
		return out, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos determinar la fecha operativa del local.")
	}

	batch, err := a.batches.LockKitchenBatch(tx.Context(), s, batchID)
	if errors.Is(err, ErrNotFound) {
		return out, stockFailure(apperror.NotFound, "preparation_not_found", "El lote indicado no existe en este local.")
	}
	if err != nil {
		return out, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos consultar el lote.")
	}
	if batch.Status != domain.KitchenBatchOpen {
		return out, stockFailure(apperror.Conflict, "preparation_not_open", "Este lote ya fue cerrado o anulado.")
	}
	sum := in.WastePortions + in.StaffPortions + in.CarryOverPortions
	if sum != batch.RemainingPortions {
		return out, stockFailure(apperror.Invalid, "invalid_preparation_close", "La suma de merma, consumo de personal y porciones para mañana ("+strconv.Itoa(sum)+") debe coincidir con las "+strconv.Itoa(batch.RemainingPortions)+" porciones restantes.")
	}

	if err := a.batches.CloseKitchenBatch(tx.Context(), s, batchID, in.WastePortions, in.StaffPortions, in.CarryOverPortions, in.Note); err != nil {
		return out, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos cerrar el lote.")
	}

	if in.CarryOverPortions > 0 {
		nextDate := nextBusinessDayForCarryOver(batch.BusinessDate, today)
		carryTotal := math.Round(float64(in.CarryOverPortions)*batch.UnitCost*10000) / 10000
		carryNote := "Saldo reservado del " + batch.BusinessDate
		if in.Note != "" {
			carryNote = carryNote + " — " + in.Note
		}
		srcID := batch.ID
		if _, err := a.batches.CreateKitchenBatch(tx.Context(), s, batch.ProductID, batch.RecipeID, nextDate, in.CarryOverPortions, carryTotal, batch.UnitCost, &srcID, carryNote); err != nil {
			return out, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos trasladar las porciones para mañana.")
		}
	}

	_ = a.audit.Record(tx.Context(), s, "kitchen_batch.closed", "kitchen_batch", batchID)
	out, err = a.batches.GetKitchenBatch(tx.Context(), s, batchID, today)
	if err != nil {
		return out, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos cargar el lote cerrado.")
	}
	if err := tx.Commit(ctx); err != nil {
		return out, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos confirmar el cierre del lote.")
	}
	return out, nil
}

func nextBusinessDayForCarryOver(batchDate, today string) string {
	// Si el lote es de un día anterior y se cierra hoy, las porciones reservadas quedan disponibles hoy mismo;
	// si el lote es de hoy (o posterior), pasan al día siguiente.
	if batchDate < today {
		return today
	}
	base, err := time.Parse("2006-01-02", batchDate)
	if err != nil {
		return today
	}
	return base.AddDate(0, 0, 1).Format("2006-01-02")
}

func (a *Stock) VoidPreparation(ctx context.Context, s scope, batchID string) (domain.KitchenBatchView, error) {
	var out domain.KitchenBatchView
	if err := a.checkPreparationsEnabled(ctx, s); err != nil {
		return out, err
	}

	tx, err := a.work.Begin(ctx, unitofwork.Options{})
	if err != nil {
		return out, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos iniciar la anulación del lote.")
	}
	defer tx.Rollback(ctx)

	today, err := a.batches.LocationBusinessDate(tx.Context(), s)
	if err != nil {
		return out, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos determinar la fecha operativa del local.")
	}

	batch, err := a.batches.LockKitchenBatch(tx.Context(), s, batchID)
	if errors.Is(err, ErrNotFound) {
		return out, stockFailure(apperror.NotFound, "preparation_not_found", "El lote indicado no existe en este local.")
	}
	if err != nil {
		return out, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos consultar el lote.")
	}
	if batch.Status != domain.KitchenBatchOpen {
		return out, stockFailure(apperror.Conflict, "preparation_not_open", "Solo se pueden anular lotes abiertos.")
	}
	if batch.SoldPortions > 0 {
		return out, stockFailure(apperror.Conflict, "preparation_has_sales", "Este lote ya tiene porciones vendidas; ciérralo registrando sus sobrantes en lugar de anularlo.")
	}
	if batch.SourceBatchID != nil {
		return out, stockFailure(apperror.Conflict, "preparation_carried_over", "Un lote trasladado del día anterior no se anula; ciérralo como merma o consumo de personal.")
	}

	moves, err := a.batches.BatchProductionMovements(tx.Context(), s, batchID)
	if err != nil {
		return out, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos recuperar los insumos del lote para revertirlos.")
	}

	if len(moves) > 0 {
		itemIDs := make([]string, 0, len(moves))
		for _, mv := range moves {
			itemIDs = append(itemIDs, mv.InventoryItemID)
		}
		sort.Strings(itemIDs)
		balances, err := a.repo.LockBalances(tx.Context(), s, itemIDs)
		if err != nil {
			return out, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos bloquear los saldos de inventario para revertir el lote.")
		}
		writes := StockWrites{}
		note := "Anulación de lote · " + batch.ProductName
		for _, mv := range moves {
			bal, ok := balances[mv.InventoryItemID]
			if !ok {
				continue
			}
			qty := domain.RoundStockQuantity(mv.Quantity)
			after := domain.RoundStockQuantity(bal.Quantity + qty)
			nextAvg := bal.AverageUnitCost
			if after > 0 {
				nextAvg = math.Round(((bal.Quantity*bal.AverageUnitCost+qty*mv.UnitCost)/after)*10000) / 10000
			}
			writes.Balances = append(writes.Balances, BalanceWrite{ItemID: mv.InventoryItemID, Quantity: after, AverageCost: nextAvg})
			m := valuedMovement(bal.ProductID, mv.InventoryItemID, "production_reversal", qty, after, mv.UnitCost, nextAvg, "kitchen_batch", batchID, note)
			m.SourceLine = domain.TransactionSourceLine
			writes.Movements = append(writes.Movements, m)
		}
		if err := a.repo.ApplyStockWrites(tx.Context(), s, writes); err != nil {
			return out, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos devolver los insumos al Kárdex.")
		}
	}

	if err := a.batches.VoidKitchenBatch(tx.Context(), s, batchID); err != nil {
		return out, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos anular el lote.")
	}

	_ = a.audit.Record(tx.Context(), s, "kitchen_batch.voided", "kitchen_batch", batchID)
	out, err = a.batches.GetKitchenBatch(tx.Context(), s, batchID, today)
	if err != nil {
		return out, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos cargar el lote anulado.")
	}
	if err := tx.Commit(ctx); err != nil {
		return out, stockFailure(apperror.Unavailable, "preparations_unavailable", "No pudimos confirmar la anulación del lote.")
	}
	return out, nil
}
