package postgres

import (
	"context"
	"math"
	"strings"

	"github.com/foods-platform/foods-backend/internal/modules/inventory/application"
	"github.com/foods-platform/foods-backend/internal/modules/inventory/domain"
	"github.com/foods-platform/foods-backend/internal/platform/database"
)

var _ application.PreparationsRepository = (*Stock)(nil)

func (r *Stock) LocationBusinessDate(ctx context.Context, s scope) (string, error) {
	var day string
	err := r.db(ctx).QueryRow(ctx, `
		SELECT to_char((now() AT TIME ZONE timezone)::date,'YYYY-MM-DD')
		FROM locations
		WHERE id=$1 AND organization_id=$2 AND active
	`, s.LocationID, s.OrganizationID).Scan(&day)
	return day, stockError(err)
}

func (r *Stock) BatchRecipes(ctx context.Context, s scope) ([]domain.KitchenBatchRecipeOption, error) {
	rows, err := r.db(ctx).Query(ctx, `
		SELECT
		  p.id::text,
		  p.name,
		  COALESCE(mc.name,'Sin categoría'),
		  pr.id::text,
		  pr.yield_quantity::text,
		  COALESCE(ob.remaining,0)::int,
		  COALESCE(ob.batches,0)::int
		FROM product_recipes pr
		JOIN products p ON p.id=pr.product_id AND p.organization_id=pr.organization_id AND p.active
		LEFT JOIN menu_categories mc ON mc.id=p.category_id AND mc.organization_id=p.organization_id
		LEFT JOIN LATERAL (
		  SELECT COALESCE(sum(kb.remaining_portions),0) AS remaining, count(*) AS batches
		  FROM kitchen_batches kb
		  WHERE kb.organization_id=pr.organization_id AND kb.location_id=$2
		    AND kb.product_id=pr.product_id AND kb.status='open'
		) ob ON true
		WHERE pr.organization_id=$1 AND pr.active AND pr.consumption_mode='batch'
		ORDER BY p.name
	`, s.OrganizationID, s.LocationID)
	if err != nil {
		return nil, err
	}
	items := []domain.KitchenBatchRecipeOption{}
	recipeIDs := []string{}
	byRecipe := map[string]int{}
	for rows.Next() {
		var row domain.KitchenBatchRecipeOption
		if err := rows.Scan(&row.ProductID, &row.ProductName, &row.CategoryName, &row.RecipeID, &row.YieldQuantity, &row.OpenRemaining, &row.OpenBatchesCount); err != nil {
			rows.Close()
			return nil, err
		}
		row.EstimatedUnitCost = "0.00"
		byRecipe[row.RecipeID] = len(items)
		recipeIDs = append(recipeIDs, row.RecipeID)
		items = append(items, row)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(recipeIDs) == 0 {
		return items, nil
	}

	ingRows, err := r.db(ctx).Query(ctx, `
		SELECT
		  ri.recipe_id::text,
		  COALESCE(p.name,ii.name),
		  pr.yield_quantity::float8,
		  ri.quantity::float8,
		  ri.waste_percent::float8,
		  COALESCE(sb.quantity,0)::float8,
		  COALESCE(sb.average_unit_cost,0)::float8
		FROM product_recipe_items ri
		JOIN product_recipes pr ON pr.id=ri.recipe_id AND pr.organization_id=ri.organization_id
		JOIN inventory_items ii ON ii.id=ri.inventory_item_id AND ii.organization_id=ri.organization_id
		LEFT JOIN products p ON p.id=ii.product_id AND p.organization_id=ii.organization_id
		LEFT JOIN stock_balances sb ON sb.organization_id=ri.organization_id AND sb.location_id=$2 AND sb.inventory_item_id=ri.inventory_item_id
		WHERE ri.organization_id=$1 AND ri.recipe_id=ANY($3::uuid[])
		ORDER BY ri.recipe_id, COALESCE(p.name,ii.name)
	`, s.OrganizationID, s.LocationID, recipeIDs)
	if err != nil {
		return nil, err
	}
	defer ingRows.Close()

	type acc struct {
		count    int
		maxPort  int
		hasLimit bool
		limiting string
		unitCost float64
	}
	stats := map[string]*acc{}
	for ingRows.Next() {
		var rID, name string
		var yield, qty, waste, stockQty, avgCost float64
		if err := ingRows.Scan(&rID, &name, &yield, &qty, &waste, &stockQty, &avgCost); err != nil {
			return nil, err
		}
		a := stats[rID]
		if a == nil {
			a = &acc{}
			stats[rID] = a
		}
		a.count++
		factor := 1 - waste/100
		if yield <= 0 || factor <= 0 || qty <= 0 {
			continue
		}
		needPerPortion := (qty / yield) / factor
		a.unitCost += needPerPortion * avgCost
		possible := int(math.Floor((stockQty + 1e-9) / needPerPortion))
		if possible < 0 {
			possible = 0
		}
		if !a.hasLimit || possible < a.maxPort {
			a.hasLimit = true
			a.maxPort = possible
			a.limiting = name
		}
	}
	if err := ingRows.Err(); err != nil {
		return nil, err
	}
	for rID, a := range stats {
		idx := byRecipe[rID]
		items[idx].IngredientsCount = a.count
		items[idx].MaxPreparable = a.maxPort
		items[idx].LimitingIngredient = a.limiting
		items[idx].EstimatedUnitCost = formatMoney4(math.Round(a.unitCost*100) / 100)
	}
	return items, nil
}

func formatMoney4(v float64) string {
	return strings.TrimRight(strings.TrimRight(
		func() string {
			// Fixed 2 decimals for display consistency
			return formatFixed2(v)
		}(), ""), "")
}

func formatFixed2(v float64) string {
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return "0.00"
	}
	neg := v < 0
	if neg {
		v = -v
	}
	cents := int64(math.Round(v * 100))
	whole := cents / 100
	frac := cents % 100
	sign := ""
	if neg && cents > 0 {
		sign = "-"
	}
	fracStr := "0" + string(rune('0'+frac))
	if frac >= 10 {
		fracStr = string(rune('0'+frac/10)) + string(rune('0'+frac%10))
	}
	return sign + int64ToString(whole) + "." + fracStr
}

func int64ToString(n int64) string {
	if n == 0 {
		return "0"
	}
	buf := [24]byte{}
	i := len(buf)
	for n > 0 {
		i--
		buf[i] = byte('0' + n%10)
		n /= 10
	}
	return string(buf[i:])
}

const kitchenBatchSelectSQL = `
	SELECT
	  kb.id::text,
	  kb.product_id::text,
	  p.name,
	  kb.recipe_id::text,
	  kb.business_date::text,
	  kb.prepared_portions,
	  kb.sold_portions,
	  kb.waste_portions,
	  kb.staff_portions,
	  kb.carried_over_portions,
	  kb.remaining_portions,
	  round(kb.total_cost,2)::text,
	  round(kb.unit_cost,2)::text,
	  round(kb.waste_portions * kb.unit_cost,2)::text,
	  round(kb.staff_portions * kb.unit_cost,2)::text,
	  kb.status,
	  kb.source_batch_id::text,
	  kb.note,
	  kb.close_note,
	  COALESCE(u_create.full_name,''),
	  COALESCE(u_close.full_name,''),
	  COALESCE(u_void.full_name,''),
	  kb.created_at,
	  kb.closed_at,
	  kb.voided_at
	FROM kitchen_batches kb
	JOIN products p ON p.id=kb.product_id AND p.organization_id=kb.organization_id
	LEFT JOIN users u_create ON u_create.id=kb.created_by
	LEFT JOIN users u_close ON u_close.id=kb.closed_by
	LEFT JOIN users u_void ON u_void.id=kb.voided_by
`

func (r *Stock) ListKitchenBatches(ctx context.Context, s scope, f application.PreparationsFilter, today string) (application.KitchenBatchesPage, error) {
	out := application.KitchenBatchesPage{
		Items:    []domain.KitchenBatchView{},
		Summary:  domain.KitchenBatchSummary{BusinessDate: today, WasteValue: "0.00", StaffValue: "0.00"},
		Page:     f.Page,
		PageSize: f.Size,
	}
	productID := database.UUIDArg(f.ProductID)
	status := strings.TrimSpace(f.Status)
	if status == "" {
		status = "open"
	}

	// Summary across active location (open batches always reflect current live state; waste/staff reflect date filter or today)
	sumFrom := f.From
	sumTo := f.To
	if sumFrom == "" && sumTo == "" {
		sumFrom = today
		sumTo = today
	}
	err := r.db(ctx).QueryRow(ctx, `
		SELECT
		  count(*) FILTER (WHERE status='open')::int,
		  COALESCE(sum(remaining_portions) FILTER (WHERE status='open'),0)::int,
		  count(*) FILTER (WHERE status='open' AND business_date < $3::date)::int,
		  COALESCE(sum(waste_portions) FILTER (WHERE status='closed' AND ($4='' OR business_date >= $4::date) AND ($5='' OR business_date <= $5::date)),0)::int,
		  round(COALESCE(sum(waste_portions * unit_cost) FILTER (WHERE status='closed' AND ($4='' OR business_date >= $4::date) AND ($5='' OR business_date <= $5::date)),0),2)::text,
		  COALESCE(sum(staff_portions) FILTER (WHERE status='closed' AND ($4='' OR business_date >= $4::date) AND ($5='' OR business_date <= $5::date)),0)::int,
		  round(COALESCE(sum(staff_portions * unit_cost) FILTER (WHERE status='closed' AND ($4='' OR business_date >= $4::date) AND ($5='' OR business_date <= $5::date)),0),2)::text
		FROM kitchen_batches
		WHERE organization_id=$1 AND location_id=$2
	`, s.OrganizationID, s.LocationID, today, sumFrom, sumTo).Scan(
		&out.Summary.OpenBatches,
		&out.Summary.OpenRemainingPortions,
		&out.Summary.PendingPreviousDaysCount,
		&out.Summary.WastePortions,
		&out.Summary.WasteValue,
		&out.Summary.StaffPortions,
		&out.Summary.StaffValue,
	)
	if err != nil {
		return out, err
	}

	where := `kb.organization_id=$1 AND kb.location_id=$2
	  AND ($3='all' OR kb.status=$3)
	  AND ($4::uuid IS NULL OR kb.product_id=$4::uuid)
	  AND ($5='' OR kb.business_date >= $5::date)
	  AND ($6='' OR kb.business_date <= $6::date)`

	if err := r.db(ctx).QueryRow(ctx, "SELECT count(*) FROM kitchen_batches kb WHERE "+where, s.OrganizationID, s.LocationID, status, productID, f.From, f.To).Scan(&out.Total); err != nil {
		return out, err
	}

	rows, err := r.db(ctx).Query(ctx, kitchenBatchSelectSQL+`
		WHERE `+where+`
		ORDER BY (kb.status='open') DESC, kb.business_date DESC, kb.created_at DESC
		LIMIT $7 OFFSET $8
	`, s.OrganizationID, s.LocationID, status, productID, f.From, f.To, f.Size, (f.Page-1)*f.Size)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var row domain.KitchenBatchView
		if err := rows.Scan(
			&row.ID, &row.ProductID, &row.ProductName, &row.RecipeID, &row.BusinessDate,
			&row.PreparedPortions, &row.SoldPortions, &row.WastePortions, &row.StaffPortions, &row.CarriedOverPortions, &row.RemainingPortions,
			&row.TotalCost, &row.UnitCost, &row.WasteValue, &row.StaffValue,
			&row.Status, &row.SourceBatchID, &row.Note, &row.CloseNote,
			&row.CreatedByName, &row.ClosedByName, &row.VoidedByName,
			&row.CreatedAt, &row.ClosedAt, &row.VoidedAt,
		); err != nil {
			return out, err
		}
		row.IsPreviousDay = row.Status == domain.KitchenBatchOpen && row.BusinessDate < today
		out.Items = append(out.Items, row)
	}
	return out, rows.Err()
}

func (r *Stock) GetKitchenBatch(ctx context.Context, s scope, batchID, today string) (domain.KitchenBatchView, error) {
	var row domain.KitchenBatchView
	err := r.db(ctx).QueryRow(ctx, kitchenBatchSelectSQL+`
		WHERE kb.id=$1 AND kb.organization_id=$2 AND kb.location_id=$3
	`, batchID, s.OrganizationID, s.LocationID).Scan(
		&row.ID, &row.ProductID, &row.ProductName, &row.RecipeID, &row.BusinessDate,
		&row.PreparedPortions, &row.SoldPortions, &row.WastePortions, &row.StaffPortions, &row.CarriedOverPortions, &row.RemainingPortions,
		&row.TotalCost, &row.UnitCost, &row.WasteValue, &row.StaffValue,
		&row.Status, &row.SourceBatchID, &row.Note, &row.CloseNote,
		&row.CreatedByName, &row.ClosedByName, &row.VoidedByName,
		&row.CreatedAt, &row.ClosedAt, &row.VoidedAt,
	)
	if err != nil {
		return row, stockError(err)
	}
	row.IsPreviousDay = row.Status == domain.KitchenBatchOpen && row.BusinessDate < today
	return row, nil
}

func (r *Stock) LockBatchRecipe(ctx context.Context, s scope, productID string) (string, string, float64, string, error) {
	var recipeID, productName, mode string
	var yield float64
	err := r.db(ctx).QueryRow(ctx, `
		SELECT pr.id::text, p.name, pr.yield_quantity::float8, pr.consumption_mode
		FROM product_recipes pr
		JOIN products p ON p.id=pr.product_id AND p.organization_id=pr.organization_id AND p.active
		WHERE pr.organization_id=$1 AND pr.product_id=$2 AND pr.active
		FOR SHARE
	`, s.OrganizationID, productID).Scan(&recipeID, &productName, &yield, &mode)
	return recipeID, productName, yield, mode, stockError(err)
}

func (r *Stock) CreateKitchenBatch(ctx context.Context, s scope, productID, recipeID, businessDate string, portions int, totalCost, unitCost float64, sourceBatchID *string, note string) (string, error) {
	var id string
	err := r.db(ctx).QueryRow(ctx, `
		INSERT INTO kitchen_batches(
			organization_id,location_id,product_id,recipe_id,business_date,
			prepared_portions,total_cost,unit_cost,source_batch_id,note,created_by
		)
		VALUES($1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10,$11)
		RETURNING id::text
	`, s.OrganizationID, s.LocationID, productID, recipeID, businessDate, portions, totalCost, unitCost, sourceBatchID, note, s.UserID).Scan(&id)
	return id, stockError(err)
}

func (r *Stock) LockKitchenBatch(ctx context.Context, s scope, batchID string) (domain.KitchenBatchLock, error) {
	var out domain.KitchenBatchLock
	err := r.db(ctx).QueryRow(ctx, `
		SELECT
		  kb.id::text, kb.product_id::text, p.name, kb.recipe_id::text, kb.business_date::text,
		  kb.prepared_portions, kb.sold_portions, kb.waste_portions, kb.staff_portions, kb.carried_over_portions, kb.remaining_portions,
		  kb.unit_cost::float8, kb.total_cost::float8, kb.status, kb.source_batch_id::text
		FROM kitchen_batches kb
		JOIN products p ON p.id=kb.product_id AND p.organization_id=kb.organization_id
		WHERE kb.id=$1 AND kb.organization_id=$2 AND kb.location_id=$3
		FOR UPDATE OF kb
	`, batchID, s.OrganizationID, s.LocationID).Scan(
		&out.ID, &out.ProductID, &out.ProductName, &out.RecipeID, &out.BusinessDate,
		&out.PreparedPortions, &out.SoldPortions, &out.WastePortions, &out.StaffPortions, &out.CarriedOverPortions, &out.RemainingPortions,
		&out.UnitCost, &out.TotalCost, &out.Status, &out.SourceBatchID,
	)
	return out, stockError(err)
}

func (r *Stock) CloseKitchenBatch(ctx context.Context, s scope, batchID string, waste, staff, carriedOver int, closeNote string) error {
	_, err := r.db(ctx).Exec(ctx, `
		UPDATE kitchen_batches
		SET status='closed',
		    waste_portions=$4,
		    staff_portions=$5,
		    carried_over_portions=$6,
		    close_note=$7,
		    closed_by=$8,
		    closed_at=now(),
		    updated_at=now()
		WHERE id=$1 AND organization_id=$2 AND location_id=$3
	`, batchID, s.OrganizationID, s.LocationID, waste, staff, carriedOver, closeNote, s.UserID)
	return stockError(err)
}

func (r *Stock) VoidKitchenBatch(ctx context.Context, s scope, batchID string) error {
	_, err := r.db(ctx).Exec(ctx, `
		UPDATE kitchen_batches
		SET status='voided',
		    voided_by=$4,
		    voided_at=now(),
		    updated_at=now()
		WHERE id=$1 AND organization_id=$2 AND location_id=$3
	`, batchID, s.OrganizationID, s.LocationID, s.UserID)
	return stockError(err)
}

func (r *Stock) BatchProductionMovements(ctx context.Context, s scope, batchID string) ([]application.BatchProductionMovement, error) {
	rows, err := r.db(ctx).Query(ctx, `
		SELECT inventory_item_id::text, product_id::text, abs(quantity_delta)::float8, unit_cost::float8
		FROM stock_movements
		WHERE organization_id=$1 AND location_id=$2 AND source_type='kitchen_batch' AND source_id=$3 AND movement_type='production'
		ORDER BY inventory_item_id
	`, s.OrganizationID, s.LocationID, batchID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []application.BatchProductionMovement{}
	for rows.Next() {
		var m application.BatchProductionMovement
		if err := rows.Scan(&m.InventoryItemID, &m.ProductID, &m.Quantity, &m.UnitCost); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

func (r *Stock) LockOpenBatchesForProducts(ctx context.Context, s scope, productIDs []string) (map[string][]domain.KitchenBatchLock, error) {
	out := map[string][]domain.KitchenBatchLock{}
	if len(productIDs) == 0 {
		return out, nil
	}
	rows, err := r.db(ctx).Query(ctx, `
		SELECT
		  kb.id::text, kb.product_id::text, p.name, kb.recipe_id::text, kb.business_date::text,
		  kb.prepared_portions, kb.sold_portions, kb.waste_portions, kb.staff_portions, kb.carried_over_portions, kb.remaining_portions,
		  kb.unit_cost::float8, kb.total_cost::float8, kb.status, kb.source_batch_id::text
		FROM kitchen_batches kb
		JOIN products p ON p.id=kb.product_id AND p.organization_id=kb.organization_id
		WHERE kb.organization_id=$1 AND kb.location_id=$2 AND kb.product_id=ANY($3::uuid[]) AND kb.status='open'
		ORDER BY kb.product_id, kb.business_date ASC, kb.created_at ASC, kb.id ASC
		FOR UPDATE OF kb
	`, s.OrganizationID, s.LocationID, productIDs)
	if err != nil {
		return nil, stockError(err)
	}
	defer rows.Close()
	for rows.Next() {
		var b domain.KitchenBatchLock
		if err := rows.Scan(
			&b.ID, &b.ProductID, &b.ProductName, &b.RecipeID, &b.BusinessDate,
			&b.PreparedPortions, &b.SoldPortions, &b.WastePortions, &b.StaffPortions, &b.CarriedOverPortions, &b.RemainingPortions,
			&b.UnitCost, &b.TotalCost, &b.Status, &b.SourceBatchID,
		); err != nil {
			return nil, err
		}
		out[b.ProductID] = append(out[b.ProductID], b)
	}
	return out, rows.Err()
}

func (r *Stock) LockOrderAllocatedBatches(ctx context.Context, s scope, orderID string, productIDs []string) (map[string][]domain.KitchenBatchLock, map[string][]domain.BatchOrderAllocation, error) {
	batchesByProduct := map[string][]domain.KitchenBatchLock{}
	allocsByProduct := map[string][]domain.BatchOrderAllocation{}
	if len(productIDs) == 0 {
		return batchesByProduct, allocsByProduct, nil
	}
	allocRows, err := r.db(ctx).Query(ctx, `
		SELECT product_id::text, batch_id::text, sum(quantity)::int, max(unit_cost)::float8
		FROM kitchen_batch_allocations
		WHERE organization_id=$1 AND location_id=$2 AND order_id=$3 AND product_id=ANY($4::uuid[])
		GROUP BY product_id, batch_id
		HAVING sum(quantity) > 0
		ORDER BY product_id, max(created_at) DESC, batch_id DESC
	`, s.OrganizationID, s.LocationID, orderID, productIDs)
	if err != nil {
		return nil, nil, stockError(err)
	}
	batchIDSet := map[string]bool{}
	batchIDs := []string{}
	for allocRows.Next() {
		var prodID string
		var a domain.BatchOrderAllocation
		if err := allocRows.Scan(&prodID, &a.BatchID, &a.Quantity, &a.UnitCost); err != nil {
			allocRows.Close()
			return nil, nil, err
		}
		allocsByProduct[prodID] = append(allocsByProduct[prodID], a)
		if !batchIDSet[a.BatchID] {
			batchIDSet[a.BatchID] = true
			batchIDs = append(batchIDs, a.BatchID)
		}
	}
	allocRows.Close()
	if err := allocRows.Err(); err != nil {
		return nil, nil, err
	}
	if len(batchIDs) == 0 {
		return batchesByProduct, allocsByProduct, nil
	}

	bRows, err := r.db(ctx).Query(ctx, `
		SELECT
		  kb.id::text, kb.product_id::text, p.name, kb.recipe_id::text, kb.business_date::text,
		  kb.prepared_portions, kb.sold_portions, kb.waste_portions, kb.staff_portions, kb.carried_over_portions, kb.remaining_portions,
		  kb.unit_cost::float8, kb.total_cost::float8, kb.status, kb.source_batch_id::text
		FROM kitchen_batches kb
		JOIN products p ON p.id=kb.product_id AND p.organization_id=kb.organization_id
		WHERE kb.organization_id=$1 AND kb.location_id=$2 AND kb.id=ANY($3::uuid[])
		ORDER BY kb.id
		FOR UPDATE OF kb
	`, s.OrganizationID, s.LocationID, batchIDs)
	if err != nil {
		return nil, nil, stockError(err)
	}
	defer bRows.Close()
	for bRows.Next() {
		var b domain.KitchenBatchLock
		if err := bRows.Scan(
			&b.ID, &b.ProductID, &b.ProductName, &b.RecipeID, &b.BusinessDate,
			&b.PreparedPortions, &b.SoldPortions, &b.WastePortions, &b.StaffPortions, &b.CarriedOverPortions, &b.RemainingPortions,
			&b.UnitCost, &b.TotalCost, &b.Status, &b.SourceBatchID,
		); err != nil {
			return nil, nil, err
		}
		batchesByProduct[b.ProductID] = append(batchesByProduct[b.ProductID], b)
	}
	return batchesByProduct, allocsByProduct, bRows.Err()
}

func (r *Stock) UpdateBatchSoldPortions(ctx context.Context, s scope, batchID string, soldPortions int, status string) error {
	_, err := r.db(ctx).Exec(ctx, `
		UPDATE kitchen_batches
		SET sold_portions=$4,
		    status=$5,
		    closed_at=CASE WHEN $5='closed' THEN COALESCE(closed_at,now()) ELSE NULL END,
		    updated_at=now()
		WHERE id=$1 AND organization_id=$2 AND location_id=$3
	`, batchID, s.OrganizationID, s.LocationID, soldPortions, status)
	return stockError(err)
}

func (r *Stock) RecordBatchAllocation(ctx context.Context, s scope, orderID, productID, batchID string, quantity int, unitCost float64) error {
	_, err := r.db(ctx).Exec(ctx, `
		INSERT INTO kitchen_batch_allocations(organization_id,location_id,order_id,product_id,batch_id,quantity,unit_cost)
		VALUES($1,$2,$3,$4,$5,$6,$7)
	`, s.OrganizationID, s.LocationID, orderID, productID, batchID, quantity, unitCost)
	return stockError(err)
}
