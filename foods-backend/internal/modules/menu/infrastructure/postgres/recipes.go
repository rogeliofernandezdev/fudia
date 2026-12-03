package postgres

import (
	"context"
	"github.com/foods-platform/foods-backend/internal/modules/menu/application"
	"github.com/foods-platform/foods-backend/internal/modules/menu/domain"
	"strings"
)

func (r *Catalog) RecipeModules(ctx context.Context, s scope) (bool, bool, error) {
	var recipes, inventory bool
	err := r.db(ctx).QueryRow(ctx, `
		SELECT COALESCE((
		         SELECT m.active AND (sub.organization_id IS NULL OR (sub.status<>'cancelled' AND m.module_key=ANY(pl.module_keys)))
		         FROM organization_modules m
		         LEFT JOIN organization_subscriptions sub ON sub.organization_id=m.organization_id
		         LEFT JOIN subscription_plans pl ON pl.id=sub.plan_id
		         WHERE m.organization_id=$1 AND m.module_key='recetas'
		       ), true),
		       COALESCE((
		         SELECT m.active AND (sub.organization_id IS NULL OR (sub.status<>'cancelled' AND m.module_key=ANY(pl.module_keys)))
		         FROM organization_modules m
		         LEFT JOIN organization_subscriptions sub ON sub.organization_id=m.organization_id
		         LEFT JOIN subscription_plans pl ON pl.id=sub.plan_id
		         WHERE m.organization_id=$1 AND m.module_key='inventario'
		       ), true)`, s.OrganizationID).Scan(&recipes, &inventory)
	return recipes, inventory, err
}

func (r *Catalog) ProductRecipeStock(ctx context.Context, s scope, productID string) (string, []domain.RecipeCapacityIngredient, bool, error) {
	var recipeID, yield string
	err := r.db(ctx).QueryRow(ctx, `
		SELECT id::text, yield_quantity::text
		FROM product_recipes
		WHERE organization_id=$1 AND product_id=$2 AND active
		FOR SHARE`, s.OrganizationID, productID).Scan(&recipeID, &yield)
	if err != nil {
		if menuError(err) == application.ErrNotFound {
			return "", nil, false, nil
		}
		return "", nil, false, menuError(err)
	}
	lockRows, err := r.db(ctx).Query(ctx, `
		SELECT sb.inventory_item_id::text
		FROM stock_balances sb
		WHERE sb.organization_id=$1 AND sb.location_id=$2
		  AND sb.inventory_item_id IN (
		    SELECT ri.inventory_item_id FROM product_recipe_items ri
		    WHERE ri.recipe_id=$3 AND ri.organization_id=$1
		  )
		ORDER BY sb.inventory_item_id
		FOR SHARE`, s.OrganizationID, s.LocationID, recipeID)
	if err != nil {
		return "", nil, false, err
	}
	for lockRows.Next() {
	}
	lockErr := lockRows.Err()
	lockRows.Close()
	if lockErr != nil {
		return "", nil, false, lockErr
	}
	rows, err := r.db(ctx).Query(ctx, `
		SELECT ri.inventory_item_id::text, COALESCE(p.name, ii.name), ii.unit,
		       COALESCE(ri.consumption_unit, ii.unit), COALESCE(ri.consumption_factor, 1)::text,
		       ri.quantity::text, ri.waste_percent::text, COALESCE(sb.quantity, 0)::text
		FROM product_recipe_items ri
		JOIN inventory_items ii ON ii.id=ri.inventory_item_id AND ii.organization_id=ri.organization_id
		LEFT JOIN products p ON p.id=ii.product_id AND p.organization_id=ii.organization_id
		LEFT JOIN stock_balances sb ON sb.organization_id=ri.organization_id AND sb.location_id=$2 AND sb.inventory_item_id=ri.inventory_item_id
		WHERE ri.recipe_id=$3 AND ri.organization_id=$1
		ORDER BY COALESCE(p.name, ii.name), ri.inventory_item_id`,
		s.OrganizationID, s.LocationID, recipeID)
	if err != nil {
		return "", nil, false, err
	}
	defer rows.Close()
	items := []domain.RecipeCapacityIngredient{}
	for rows.Next() {
		var x domain.RecipeCapacityIngredient
		if err = rows.Scan(&x.InventoryItemID, &x.Name, &x.Unit, &x.ConsumptionUnit, &x.ConsumptionFactor, &x.Quantity, &x.WastePercent, &x.AvailableStock); err != nil {
			return "", nil, false, err
		}
		items = append(items, x)
	}
	return yield, items, true, rows.Err()
}

func (r *Catalog) RecipeIngredientStocks(ctx context.Context, s scope, itemIDs []string) (map[string]domain.RecipeCapacityIngredient, error) {
	out := map[string]domain.RecipeCapacityIngredient{}
	if len(itemIDs) == 0 {
		return out, nil
	}
	lockRows, err := r.db(ctx).Query(ctx, `
		SELECT sb.inventory_item_id::text
		FROM stock_balances sb
		WHERE sb.organization_id=$1 AND sb.location_id=$2 AND sb.inventory_item_id=ANY($3::uuid[])
		ORDER BY sb.inventory_item_id
		FOR SHARE`, s.OrganizationID, s.LocationID, itemIDs)
	if err != nil {
		return nil, err
	}
	for lockRows.Next() {
	}
	lockErr := lockRows.Err()
	lockRows.Close()
	if lockErr != nil {
		return nil, lockErr
	}
	rows, err := r.db(ctx).Query(ctx, `
		SELECT ii.id::text, COALESCE(p.name, ii.name), ii.unit, COALESCE(sb.quantity, 0)::text
		FROM inventory_items ii
		LEFT JOIN products p ON p.id=ii.product_id AND p.organization_id=ii.organization_id
		LEFT JOIN stock_balances sb ON sb.organization_id=ii.organization_id AND sb.location_id=$2 AND sb.inventory_item_id=ii.id
		WHERE ii.organization_id=$1 AND ii.id=ANY($3::uuid[])
		ORDER BY ii.id`, s.OrganizationID, s.LocationID, itemIDs)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var x domain.RecipeCapacityIngredient
		if err = rows.Scan(&x.InventoryItemID, &x.Name, &x.Unit, &x.AvailableStock); err != nil {
			return nil, err
		}
		out[x.InventoryItemID] = x
	}
	return out, rows.Err()
}

func (r *Catalog) RecipeCapacities(ctx context.Context, s scope, productIDs []string) (map[string]domain.RecipeCapacity, error) {
	out := map[string]domain.RecipeCapacity{}
	if len(productIDs) == 0 {
		return out, nil
	}
	rows, err := r.db(ctx).Query(ctx, `
		SELECT pr.product_id::text, pr.yield_quantity::text,
		       ri.inventory_item_id::text, COALESCE(p.name, ii.name), ii.unit,
		       COALESCE(ri.consumption_unit, ii.unit), COALESCE(ri.consumption_factor, 1)::text,
		       ri.quantity::text, ri.waste_percent::text, COALESCE(sb.quantity, 0)::text
		FROM product_recipes pr
		JOIN product_recipe_items ri ON ri.recipe_id=pr.id AND ri.organization_id=pr.organization_id
		JOIN inventory_items ii ON ii.id=ri.inventory_item_id AND ii.organization_id=ri.organization_id
		LEFT JOIN products p ON p.id=ii.product_id AND p.organization_id=ii.organization_id
		LEFT JOIN stock_balances sb ON sb.organization_id=ri.organization_id AND sb.location_id=$2 AND sb.inventory_item_id=ri.inventory_item_id
		WHERE pr.organization_id=$1 AND pr.product_id=ANY($3::uuid[]) AND pr.active AND pr.consumption_mode='on_sale'
		ORDER BY pr.product_id, COALESCE(p.name, ii.name), ri.inventory_item_id`,
		s.OrganizationID, s.LocationID, productIDs)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	type group struct {
		yield string
		items []domain.RecipeCapacityIngredient
	}
	byProduct := map[string]*group{}
	for rows.Next() {
		var productID, yield string
		var x domain.RecipeCapacityIngredient
		if err = rows.Scan(&productID, &yield, &x.InventoryItemID, &x.Name, &x.Unit, &x.ConsumptionUnit, &x.ConsumptionFactor, &x.Quantity, &x.WastePercent, &x.AvailableStock); err != nil {
			return nil, err
		}
		g := byProduct[productID]
		if g == nil {
			g = &group{yield: yield}
			byProduct[productID] = g
		}
		g.items = append(g.items, x)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	for productID, g := range byProduct {
		if cap, ok := domain.EvaluateRecipeCapacity(g.yield, g.items); ok {
			out[productID] = cap
		}
	}
	return out, nil
}

func (r *Catalog) RecipePricingSettings(ctx context.Context, s scope) (domain.RecipePricingSettings, error) {
	var out domain.RecipePricingSettings
	err := r.db(ctx).QueryRow(ctx, `SELECT recipe_food_cost_percent::float8 FROM organizations WHERE id=$1 AND active`, s.OrganizationID).Scan(&out.FoodCostPercent)
	return out, menuError(err)
}
func (r *Catalog) SaveRecipePricingSettings(ctx context.Context, s scope, in domain.RecipePricingSettings) (domain.RecipePricingSettings, error) {
	var out domain.RecipePricingSettings
	err := r.db(ctx).QueryRow(ctx, `UPDATE organizations SET recipe_food_cost_percent=$2,updated_at=now() WHERE id=$1 AND active RETURNING recipe_food_cost_percent::float8`, s.OrganizationID, in.FoodCostPercent).Scan(&out.FoodCostPercent)
	return out, menuError(err)
}

func (r *Catalog) LockRecipeProduct(ctx context.Context, s scope, productID string) (string, string, error) {
	var productName string
	var control string
	err := r.db(ctx).QueryRow(ctx, `SELECT name,quantity_control FROM products WHERE id=$1 AND organization_id=$2 AND active FOR UPDATE`, productID, s.OrganizationID).Scan(&productName, &control)
	return productName, control, menuError(err)
}
func (r *Catalog) SaveRecipe(ctx context.Context, s scope, productID string, in domain.RecipeInput) (string, error) {
	var recipeID string
	mode := in.ConsumptionMode
	if mode == "" {
		mode = "on_sale"
	}
	err := r.db(ctx).QueryRow(ctx, `
		INSERT INTO product_recipes(organization_id,product_id,yield_quantity,consumption_mode,notes,active,created_by,updated_by)
		VALUES($1,$2,$3,$4,$5,$6,$7,$7)
		ON CONFLICT(organization_id,product_id)
		DO UPDATE SET yield_quantity=EXCLUDED.yield_quantity,consumption_mode=EXCLUDED.consumption_mode,notes=EXCLUDED.notes,active=EXCLUDED.active,updated_by=EXCLUDED.updated_by,updated_at=now()
		RETURNING id
	`, s.OrganizationID, productID, in.YieldQuantity, mode, strings.TrimSpace(in.Notes), in.Active, s.UserID).Scan(&recipeID)
	return recipeID, menuError(err)
}
func (r *Catalog) DeleteRecipeIngredients(ctx context.Context, s scope, recipeID string) (int64, error) {
	tag, err := r.db(ctx).Exec(ctx, `DELETE FROM product_recipe_items WHERE recipe_id=$1 AND organization_id=$2`, recipeID, s.OrganizationID)
	return tag.RowsAffected(), menuError(err)
}
func (r *Catalog) CreateRecipeIngredient(ctx context.Context, s scope, recipeID string, x domain.RecipeIngredientInput) (int64, error) {
	tag, err := r.db(ctx).Exec(ctx, `INSERT INTO product_recipe_items(organization_id,recipe_id,inventory_item_id,quantity,waste_percent,consumption_unit,consumption_quantity,consumption_factor) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, s.OrganizationID, recipeID, x.InventoryItemID, x.BaseQuantity, x.WastePercent, x.ConsumptionUnit, x.ConsumptionQuantityValue, x.ConsumptionFactor)
	return tag.RowsAffected(), menuError(err)
}
func (r *Catalog) Recipes(ctx context.Context, s scope, f application.CatalogFilter) (application.RecipePage, error) {
	out := application.RecipePage{Items: []domain.RecipeSummary{}, Page: f.Page, PageSize: f.Size}
	q := strings.TrimSpace(f.Query)
	err := r.db(ctx).QueryRow(ctx, `
		SELECT count(*) FROM product_recipes pr
		JOIN products p ON p.id=pr.product_id AND p.organization_id=pr.organization_id
		WHERE pr.organization_id=$1 AND ($2='' OR p.name ILIKE '%'||$2||'%')
	`, s.OrganizationID, q).Scan(&out.Total)
	if err != nil {
		return out, err
	}
	rows, err := r.db(ctx).Query(ctx, `
		SELECT pr.id,pr.product_id,p.name,pr.yield_quantity::text,pr.consumption_mode,pr.notes,pr.active,pr.updated_at,
		  costing.item_count,
		  (ceil(costing.portion_cost/(o.recipe_food_cost_percent/100)*power(10,fp.currency_decimals))/power(10,fp.currency_decimals))::text
		FROM product_recipes pr
		JOIN products p ON p.id=pr.product_id AND p.organization_id=pr.organization_id
		JOIN organizations o ON o.id=pr.organization_id
		LEFT JOIN organization_fiscal_profiles fp ON fp.organization_id=pr.organization_id AND fp.is_default AND fp.active
		LEFT JOIN LATERAL (
		  SELECT count(*) AS item_count,
		    CASE WHEN count(*)>0 AND bool_and(COALESCE(sb.average_unit_cost,0)>0)
		    THEN sum(ri.quantity*sb.average_unit_cost/NULLIF(1-ri.waste_percent/100,0))/pr.yield_quantity END AS portion_cost
		  FROM product_recipe_items ri
		  LEFT JOIN stock_balances sb ON sb.organization_id=ri.organization_id AND sb.inventory_item_id=ri.inventory_item_id AND sb.location_id=$5
		  WHERE ri.recipe_id=pr.id AND ri.organization_id=pr.organization_id
		) costing ON true
		WHERE pr.organization_id=$1 AND ($2='' OR p.name ILIKE '%'||$2||'%')
		ORDER BY pr.active DESC,p.name LIMIT $3 OFFSET $4
	`, s.OrganizationID, q, f.Size, (f.Page-1)*f.Size, s.LocationID)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var x domain.RecipeSummary
		if err = rows.Scan(&x.ID, &x.ProductID, &x.ProductName, &x.YieldQuantity, &x.ConsumptionMode, &x.Notes, &x.Active, &x.UpdatedAt, &x.ItemCount, &x.SuggestedPrice); err != nil {
			return out, err
		}
		out.Items = append(out.Items, x)
	}
	return out, rows.Err()
}

func (r *Catalog) Recipe(ctx context.Context, s scope, productID string) (domain.RecipeView, error) {
	var out domain.RecipeView
	err := r.db(ctx).QueryRow(ctx, `
		SELECT pr.id,pr.product_id,p.name,pr.yield_quantity::text,pr.consumption_mode,pr.notes,pr.active,pr.updated_at
		FROM product_recipes pr JOIN products p ON p.id=pr.product_id AND p.organization_id=pr.organization_id
		WHERE pr.product_id=$1 AND pr.organization_id=$2
	`, productID, s.OrganizationID).Scan(&out.ID, &out.ProductID, &out.ProductName, &out.YieldQuantity, &out.ConsumptionMode, &out.Notes, &out.Active, &out.UpdatedAt)
	if err != nil {
		return out, menuError(err)
	}
	rows, err := r.db(ctx).Query(ctx, `
		SELECT ri.id,ri.inventory_item_id,COALESCE(p.name,ii.name),ii.unit,ri.quantity::text,ri.waste_percent::text,
		 COALESCE(ri.consumption_unit,ii.unit),COALESCE(ri.consumption_quantity,ri.quantity)::text,COALESCE(ri.consumption_factor,1)::text
		FROM product_recipe_items ri
		JOIN inventory_items ii ON ii.id=ri.inventory_item_id AND ii.organization_id=ri.organization_id
		LEFT JOIN products p ON p.id=ii.product_id AND p.organization_id=ii.organization_id
		WHERE ri.recipe_id=$1 AND ri.organization_id=$2 ORDER BY COALESCE(p.name,ii.name)
	`, out.ID, s.OrganizationID)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	out.Items = []domain.RecipeItemView{}
	for rows.Next() {
		var x domain.RecipeItemView
		if err = rows.Scan(&x.ID, &x.InventoryItemID, &x.Name, &x.Unit, &x.Quantity, &x.WastePercent, &x.ConsumptionUnit, &x.ConsumptionQuantity, &x.ConsumptionFactor); err != nil {
			return out, err
		}
		out.Items = append(out.Items, x)
	}
	return out, rows.Err()
}
