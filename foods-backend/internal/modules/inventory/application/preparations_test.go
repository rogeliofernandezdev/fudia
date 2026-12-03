package application

import (
	"context"
	"errors"
	"testing"

	"github.com/foods-platform/foods-backend/internal/modules/inventory/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
)

type batchTestTx struct {
	ctx                   context.Context
	committed, rolledBack bool
}

func (t *batchTestTx) Context() context.Context       { return t.ctx }
func (t *batchTestTx) Commit(context.Context) error   { t.committed = true; return nil }
func (t *batchTestTx) Rollback(context.Context) error { t.rolledBack = true; return nil }

type batchTestWork struct{ tx *batchTestTx }

func (w *batchTestWork) Begin(ctx context.Context, _ unitofwork.Options) (unitofwork.Transaction, error) {
	if w.tx == nil {
		w.tx = &batchTestTx{ctx: ctx}
	}
	return w.tx, nil
}

type noopAudit struct{}

func (noopAudit) Record(context.Context, requestscope.Scope, string, string, string) error { return nil }

type stubBatchStockRepo struct {
	StockRepository
	balances    map[string]domain.InventoryBalanceLock
	ingredients map[string][]domain.RecipeIngredient
	recipes     map[string]domain.ActiveRecipe
	products    map[string]domain.QuantityProduct
	writes      []StockWrites
	today       string
	batches     map[string]*domain.KitchenBatchLock
	batchOrder  []string
	allocations map[string][]domain.BatchOrderAllocation
	prodMoves   map[string][]BatchProductionMovement
	seq         int
}

func (r *stubBatchStockRepo) OrderBusinessDate(context.Context, scope, string) (string, error) {
	return r.today, nil
}
func (r *stubBatchStockRepo) RecipeModules(context.Context, scope) (bool, bool, error) {
	return true, true, nil
}
func (r *stubBatchStockRepo) ActiveRecipes(_ context.Context, _ scope, ids []string) (map[string]domain.ActiveRecipe, error) {
	out := map[string]domain.ActiveRecipe{}
	for _, id := range ids {
		if rec, ok := r.recipes[id]; ok {
			out[id] = rec
		}
	}
	return out, nil
}
func (r *stubBatchStockRepo) LockQuantityProducts(_ context.Context, _ scope, ids []string) (map[string]domain.QuantityProduct, error) {
	out := map[string]domain.QuantityProduct{}
	for _, id := range ids {
		if p, ok := r.products[id]; ok {
			out[id] = p
		}
	}
	return out, nil
}
func (r *stubBatchStockRepo) LockPortionsFor(context.Context, scope, []string, string) (map[string]domain.PortionLock, error) {
	return map[string]domain.PortionLock{}, nil
}
func (r *stubBatchStockRepo) LockProductInventories(context.Context, scope, []string) (map[string]string, error) {
	return map[string]string{}, nil
}
func (r *stubBatchStockRepo) RecipeIngredientsFor(_ context.Context, _ scope, recipeIDs []string) (map[string][]domain.RecipeIngredient, error) {
	out := map[string][]domain.RecipeIngredient{}
	for _, id := range recipeIDs {
		out[id] = r.ingredients[id]
	}
	return out, nil
}
func (r *stubBatchStockRepo) LockBalances(_ context.Context, _ scope, itemIDs []string) (map[string]domain.InventoryBalanceLock, error) {
	out := map[string]domain.InventoryBalanceLock{}
	for _, id := range itemIDs {
		if b, ok := r.balances[id]; ok {
			out[id] = b
		}
	}
	return out, nil
}
func (r *stubBatchStockRepo) ApplyStockWrites(_ context.Context, _ scope, w StockWrites) error {
	r.writes = append(r.writes, w)
	for _, b := range w.Balances {
		cur := r.balances[b.ItemID]
		cur.Quantity = b.Quantity
		cur.AverageUnitCost = b.AverageCost
		r.balances[b.ItemID] = cur
	}
	for _, m := range w.Movements {
		if m.Type == "production" {
			r.prodMoves[m.SourceID] = append(r.prodMoves[m.SourceID], BatchProductionMovement{
				InventoryItemID: m.ItemID,
				ProductID:       m.ProductID,
				Quantity:        -m.Delta,
				UnitCost:        m.UnitCost,
			})
		}
	}
	return nil
}

// PreparationsRepository methods
func (r *stubBatchStockRepo) LocationBusinessDate(context.Context, scope) (string, error) {
	return r.today, nil
}
func (r *stubBatchStockRepo) BatchRecipes(context.Context, scope) ([]domain.KitchenBatchRecipeOption, error) {
	return nil, nil
}
func (r *stubBatchStockRepo) ListKitchenBatches(context.Context, scope, PreparationsFilter, string) (KitchenBatchesPage, error) {
	return KitchenBatchesPage{}, nil
}
func (r *stubBatchStockRepo) GetKitchenBatch(_ context.Context, _ scope, batchID, _ string) (domain.KitchenBatchView, error) {
	b, ok := r.batches[batchID]
	if !ok {
		return domain.KitchenBatchView{}, ErrNotFound
	}
	return domain.KitchenBatchView{
		ID:                  b.ID,
		ProductID:           b.ProductID,
		ProductName:         b.ProductName,
		RecipeID:            b.RecipeID,
		BusinessDate:        b.BusinessDate,
		PreparedPortions:    b.PreparedPortions,
		SoldPortions:        b.SoldPortions,
		WastePortions:       b.WastePortions,
		StaffPortions:       b.StaffPortions,
		CarriedOverPortions: b.CarriedOverPortions,
		RemainingPortions:   b.RemainingPortions,
		Status:              b.Status,
		SourceBatchID:       b.SourceBatchID,
	}, nil
}
func (r *stubBatchStockRepo) LockBatchRecipe(_ context.Context, _ scope, productID string) (string, string, float64, string, error) {
	rec, ok := r.recipes[productID]
	if !ok {
		return "", "", 0, "", ErrNotFound
	}
	return rec.ID, r.products[productID].Name, rec.Yield, rec.ConsumptionMode, nil
}
func (r *stubBatchStockRepo) CreateKitchenBatch(_ context.Context, _ scope, productID, recipeID, businessDate string, portions int, totalCost, unitCost float64, sourceBatchID *string, _ string) (string, error) {
	r.seq++
	id := "batch-" + string(rune('0'+r.seq))
	r.batches[id] = &domain.KitchenBatchLock{
		ID:                id,
		ProductID:         productID,
		ProductName:       r.products[productID].Name,
		RecipeID:          recipeID,
		BusinessDate:      businessDate,
		PreparedPortions:  portions,
		RemainingPortions: portions,
		TotalCost:         totalCost,
		UnitCost:          unitCost,
		Status:            domain.KitchenBatchOpen,
		SourceBatchID:     sourceBatchID,
	}
	r.batchOrder = append(r.batchOrder, id)
	return id, nil
}
func (r *stubBatchStockRepo) LockKitchenBatch(_ context.Context, _ scope, batchID string) (domain.KitchenBatchLock, error) {
	b, ok := r.batches[batchID]
	if !ok {
		return domain.KitchenBatchLock{}, ErrNotFound
	}
	return *b, nil
}
func (r *stubBatchStockRepo) CloseKitchenBatch(_ context.Context, _ scope, batchID string, waste, staff, carriedOver int, _ string) error {
	b := r.batches[batchID]
	b.Status = domain.KitchenBatchClosed
	b.WastePortions = waste
	b.StaffPortions = staff
	b.CarriedOverPortions = carriedOver
	b.RemainingPortions = b.PreparedPortions - b.SoldPortions - waste - staff - carriedOver
	return nil
}
func (r *stubBatchStockRepo) VoidKitchenBatch(_ context.Context, _ scope, batchID string) error {
	b := r.batches[batchID]
	b.Status = domain.KitchenBatchVoided
	return nil
}
func (r *stubBatchStockRepo) BatchProductionMovements(_ context.Context, _ scope, batchID string) ([]BatchProductionMovement, error) {
	return r.prodMoves[batchID], nil
}
func (r *stubBatchStockRepo) LockOpenBatchesForProducts(_ context.Context, _ scope, productIDs []string) (map[string][]domain.KitchenBatchLock, error) {
	want := map[string]bool{}
	for _, id := range productIDs {
		want[id] = true
	}
	out := map[string][]domain.KitchenBatchLock{}
	for _, id := range r.batchOrder {
		b := r.batches[id]
		if want[b.ProductID] && b.Status == domain.KitchenBatchOpen {
			out[b.ProductID] = append(out[b.ProductID], *b)
		}
	}
	return out, nil
}
func (r *stubBatchStockRepo) LockOrderAllocatedBatches(_ context.Context, _ scope, orderID string, productIDs []string) (map[string][]domain.KitchenBatchLock, map[string][]domain.BatchOrderAllocation, error) {
	batchesByProd := map[string][]domain.KitchenBatchLock{}
	allocsByProd := map[string][]domain.BatchOrderAllocation{}
	for _, prodID := range productIDs {
		key := orderID + ":" + prodID
		allocs := r.allocations[key]
		// LIFO order
		for i := len(allocs) - 1; i >= 0; i-- {
			a := allocs[i]
			allocsByProd[prodID] = append(allocsByProd[prodID], a)
			batchesByProd[prodID] = append(batchesByProd[prodID], *r.batches[a.BatchID])
		}
	}
	return batchesByProd, allocsByProd, nil
}
func (r *stubBatchStockRepo) UpdateBatchSoldPortions(_ context.Context, _ scope, batchID string, soldPortions int, status string) error {
	b := r.batches[batchID]
	b.SoldPortions = soldPortions
	b.Status = status
	b.RemainingPortions = b.PreparedPortions - b.SoldPortions - b.WastePortions - b.StaffPortions - b.CarriedOverPortions
	return nil
}
func (r *stubBatchStockRepo) RecordBatchAllocation(_ context.Context, _ scope, orderID, productID, batchID string, quantity int, unitCost float64) error {
	key := orderID + ":" + productID
	r.allocations[key] = append(r.allocations[key], domain.BatchOrderAllocation{BatchID: batchID, Quantity: quantity, UnitCost: unitCost})
	return nil
}

func newBatchTestRepo() *stubBatchStockRepo {
	return &stubBatchStockRepo{
		today: "2026-12-03",
		products: map[string]domain.QuantityProduct{
			"soup": {Name: "Sopa de pollo", Control: "none"},
		},
		recipes: map[string]domain.ActiveRecipe{
			"soup": {ID: "rec-soup", Yield: 1, ConsumptionMode: domain.RecipeConsumptionBatch},
		},
		ingredients: map[string][]domain.RecipeIngredient{
			"rec-soup": {
				{ItemID: "chicken", Quantity: 0.2, WastePercent: 0}, // 0.2 kg * 15 = S/ 3.00 per portion
			},
		},
		balances: map[string]domain.InventoryBalanceLock{
			"chicken": {Name: "Pollo", Unit: "kg", Quantity: 10, AverageUnitCost: 15},
		},
		batches:     map[string]*domain.KitchenBatchLock{},
		allocations: map[string][]domain.BatchOrderAllocation{},
		prodMoves:   map[string][]BatchProductionMovement{},
	}
}

func TestKitchenBatchEndToEndLifecycle(t *testing.T) {
	repo := newBatchTestRepo()
	svc := NewStock(repo, &batchTestWork{}, noopAudit{})
	s := requestscope.Scope{OrganizationID: "org-1", LocationID: "loc-1", UserID: "user-1"}

	// 1. Crear lote de 12 porciones -> descuenta 2.4 kg de pollo a S/ 15/kg = S/ 36.00 (S/ 3.00/porción)
	b1, err := svc.CreatePreparation(context.Background(), s, domain.KitchenBatchCreateInput{
		ProductID: "soup",
		Portions:  12,
		Note:      "Olla almuerzo",
	})
	if err != nil {
		t.Fatalf("create batch failed: %v", err)
	}
	if repo.balances["chicken"].Quantity != 7.6 {
		t.Fatalf("expected 7.6 kg remaining chicken, got %v", repo.balances["chicken"].Quantity)
	}
	if repo.batches[b1.ID].TotalCost != 36 || repo.batches[b1.ID].UnitCost != 3 {
		t.Fatalf("unexpected batch cost: total=%v unit=%v", repo.batches[b1.ID].TotalCost, repo.batches[b1.ID].UnitCost)
	}

	// 2. DesiredRecipeUsage NO debe descontar insumos al vender un plato en modo batch
	recipeUsage, err := svc.DesiredRecipeUsage(context.Background(), s, map[string]float64{"soup": 9})
	if err != nil {
		t.Fatalf("DesiredRecipeUsage failed: %v", err)
	}
	if len(recipeUsage) != 0 {
		t.Fatalf("batch recipe must NOT consume raw ingredients on sale, got %v", recipeUsage)
	}

	// 3. Vender 9 porciones baja el lote sin tocar insumos
	if err := svc.ApplyOrderQuantityDelta(context.Background(), s, "order-1", map[string]float64{"soup": 9}, "sale"); err != nil {
		t.Fatalf("sale from batch failed: %v", err)
	}
	if repo.batches[b1.ID].SoldPortions != 9 || repo.batches[b1.ID].RemainingPortions != 3 {
		t.Fatalf("expected 9 sold / 3 remaining, got %+v", repo.batches[b1.ID])
	}
	if repo.balances["chicken"].Quantity != 7.6 {
		t.Fatalf("chicken stock must stay 7.6 after sale, got %v", repo.balances["chicken"].Quantity)
	}

	// 4. Intentar vender 4 porciones (solo quedan 3) debe rechazar con insufficient_batch_portions
	err = svc.ApplyOrderQuantityDelta(context.Background(), s, "order-2", map[string]float64{"soup": 4}, "sale")
	var problem *apperror.Error
	if !errors.As(err, &problem) || problem.Code != "insufficient_batch_portions" {
		t.Fatalf("expected insufficient_batch_portions, got %v", err)
	}

	// 5. No se puede anular un lote que ya tiene porciones vendidas
	_, err = svc.VoidPreparation(context.Background(), s, b1.ID)
	if !errors.As(err, &problem) || problem.Code != "preparation_has_sales" {
		t.Fatalf("expected preparation_has_sales, got %v", err)
	}

	// 6. Cerrar lote: 1 personal, 1 merma, 1 guardar para mañana -> crea nuevo lote para mañana sin descontar pollo
	closed, err := svc.ClosePreparation(context.Background(), s, b1.ID, domain.KitchenBatchCloseInput{
		WastePortions:     1,
		StaffPortions:     1,
		CarryOverPortions: 1,
		Note:              "Cierre turno",
	})
	if err != nil {
		t.Fatalf("close batch failed: %v", err)
	}
	if closed.Status != domain.KitchenBatchClosed || closed.RemainingPortions != 0 {
		t.Fatalf("expected closed batch with 0 remaining, got %+v", closed)
	}
	if len(repo.batches) != 2 {
		t.Fatalf("expected carry-over batch created, got %d batches", len(repo.batches))
	}
	carry := repo.batches[repo.batchOrder[1]]
	if carry.BusinessDate != "2026-12-04" || carry.PreparedPortions != 1 || carry.UnitCost != 3 {
		t.Fatalf("unexpected carry-over batch: %+v", carry)
	}
	if repo.balances["chicken"].Quantity != 7.6 {
		t.Fatalf("carry-over must not re-deduct chicken, got %v", repo.balances["chicken"].Quantity)
	}
}

func TestKitchenBatchVoidReversesStock(t *testing.T) {
	repo := newBatchTestRepo()
	svc := NewStock(repo, &batchTestWork{}, noopAudit{})
	s := requestscope.Scope{OrganizationID: "org-1", LocationID: "loc-1", UserID: "user-1"}

	b, err := svc.CreatePreparation(context.Background(), s, domain.KitchenBatchCreateInput{
		ProductID: "soup",
		Portions:  10,
	})
	if err != nil {
		t.Fatal(err)
	}
	if repo.balances["chicken"].Quantity != 8 {
		t.Fatalf("expected 8 kg after 10 portions, got %v", repo.balances["chicken"].Quantity)
	}

	voided, err := svc.VoidPreparation(context.Background(), s, b.ID)
	if err != nil {
		t.Fatalf("void failed: %v", err)
	}
	if voided.Status != domain.KitchenBatchVoided {
		t.Fatalf("expected voided status, got %s", voided.Status)
	}
	if repo.balances["chicken"].Quantity != 10 {
		t.Fatalf("expected 10 kg restored after void, got %v", repo.balances["chicken"].Quantity)
	}
}
