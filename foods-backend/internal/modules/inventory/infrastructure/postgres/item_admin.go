package postgres

import (
	"context"
	"encoding/json"

	"github.com/foods-platform/foods-backend/internal/modules/inventory/application"
	"github.com/foods-platform/foods-backend/internal/modules/inventory/domain"
)

var _ application.ItemAdminRepository = (*Stock)(nil)

// openPurchaseStatuses are purchase orders that can still receive stock.
const openPurchaseStatuses = `('draft','pending_approval','approved','partially_received')`

// inProgressPurchaseStatuses are confirmed or submitted purchase orders awaiting receipt.
const inProgressPurchaseStatuses = `('pending_approval','approved','partially_received')`

// itemHistorySQL is true when any real operational record, in any location,
// references the article. Draft, pending-approval, approved-unreceived and
// cancelled purchase orders never moved stock and do not count as history;
// active recipes are evaluated explicitly by UnitChangeBlockers.
const itemHistorySQL = `(
  EXISTS(SELECT 1 FROM stock_movements x WHERE x.organization_id=ii.organization_id AND x.inventory_item_id=ii.id)
  OR EXISTS(SELECT 1 FROM inventory_entries x WHERE x.organization_id=ii.organization_id AND x.inventory_item_id=ii.id)
  OR EXISTS(SELECT 1 FROM inventory_adjustments x WHERE x.organization_id=ii.organization_id AND x.inventory_item_id=ii.id)
  OR EXISTS(
    SELECT 1 FROM purchase_order_items x
    JOIN purchase_orders po ON po.id=x.purchase_order_id AND po.organization_id=x.organization_id
    WHERE x.organization_id=ii.organization_id AND x.inventory_item_id=ii.id
      AND po.status IN ('partially_received','received')
  )
  OR EXISTS(SELECT 1 FROM purchase_return_items x WHERE x.organization_id=ii.organization_id AND x.inventory_item_id=ii.id)
  OR EXISTS(SELECT 1 FROM inventory_transfer_items x WHERE x.organization_id=ii.organization_id AND x.inventory_item_id=ii.id)
  OR EXISTS(SELECT 1 FROM stock_balances x WHERE x.organization_id=ii.organization_id AND x.inventory_item_id=ii.id AND x.quantity<>0)
)`

func (r *Stock) ItemFacts(ctx context.Context, s scope, id string, lock bool) (domain.ItemFacts, error) {
	var f domain.ItemFacts
	var productDestination *string
	query := `
		SELECT ii.id,ii.product_id,p.name,COALESCE(p.name,ii.name),ii.unit,COALESCE(u.name,ii.unit),
		       COALESCE(m.family,''),COALESCE(u.countable,false),
		       ils.inventory_item_id IS NOT NULL OR sb.inventory_item_id IS NOT NULL,
		       COALESCE(ils.active,sb.inventory_item_id IS NOT NULL),COALESCE(sb.quantity,0)::float8,
		       COALESCE(sb.average_unit_cost,0)::text,` + stockValueSQL + `,
		       COALESCE(ils.minimum_stock,ii.minimum_stock)::float8,
		       COALESCE(ils.optimal_stock,COALESCE(ils.reorder_point,COALESCE(ils.minimum_stock,ii.minimum_stock)))::float8,
		       ` + itemStockStatusSQL + `,p.service_destination,
		       ` + itemHistorySQL + `,
		       (SELECT count(DISTINCT po.id) FROM purchase_order_items poi
		         JOIN purchase_orders po ON po.id=poi.purchase_order_id AND po.organization_id=poi.organization_id
		         WHERE poi.organization_id=ii.organization_id AND poi.inventory_item_id=ii.id
		           AND po.location_id=$3 AND po.status IN ` + openPurchaseStatuses + `)::int,
		       (SELECT count(DISTINCT po.id) FROM purchase_order_items poi
		         JOIN purchase_orders po ON po.id=poi.purchase_order_id AND po.organization_id=poi.organization_id
		         WHERE poi.organization_id=ii.organization_id AND poi.inventory_item_id=ii.id
		           AND po.status='draft')::int,
		       (SELECT count(DISTINCT po.id) FROM purchase_order_items poi
		         JOIN purchase_orders po ON po.id=poi.purchase_order_id AND po.organization_id=poi.organization_id
		         WHERE poi.organization_id=ii.organization_id AND poi.inventory_item_id=ii.id
		           AND po.status IN ` + inProgressPurchaseStatuses + `)::int,
		       EXISTS(SELECT 1 FROM stock_balances x WHERE x.organization_id=ii.organization_id AND x.inventory_item_id=ii.id AND x.quantity<>trunc(x.quantity))
		       OR EXISTS(SELECT 1 FROM inventory_location_settings x WHERE x.organization_id=ii.organization_id AND x.inventory_item_id=ii.id
		         AND (x.minimum_stock<>trunc(x.minimum_stock) OR x.reorder_point<>trunc(x.reorder_point) OR x.optimal_stock<>trunc(x.optimal_stock)))
		FROM inventory_items ii
		LEFT JOIN products p ON p.id=ii.product_id AND p.organization_id=ii.organization_id
		LEFT JOIN inventory_units u ON u.organization_id=ii.organization_id AND u.code=ii.unit
		LEFT JOIN inventory_measurement_units m ON m.code=ii.unit
		LEFT JOIN inventory_location_settings ils ON ils.organization_id=ii.organization_id AND ils.location_id=$3 AND ils.inventory_item_id=ii.id
		LEFT JOIN stock_balances sb ON sb.organization_id=ii.organization_id AND sb.location_id=$3 AND sb.inventory_item_id=ii.id
		WHERE ii.organization_id=$1 AND ii.id=$2 AND ii.active
		  AND EXISTS(SELECT 1 FROM locations l WHERE l.organization_id=$1 AND l.id=$3 AND l.active)`
	if lock {
		query += ` FOR UPDATE OF ii`
	}
	err := r.db(ctx).QueryRow(ctx, query, s.OrganizationID, id, s.LocationID).Scan(
		&f.InventoryItemID, &f.ProductID, &f.ProductName, &f.Name, &f.Unit, &f.UnitName, &f.UnitFamily, &f.UnitCountable,
		&f.AssignedHere, &f.ActiveHere, &f.QuantityHere, &f.AverageUnitCost, &f.StockValue,
		&f.MinimumStock, &f.OptimalStock, &f.Status, &productDestination,
		&f.HasHistory, &f.OpenOrdersHere, &f.DraftOrdersAny, &f.InProgressOrdersAny, &f.FractionalAnyStock)
	if err != nil {
		return f, stockError(err)
	}
	recipes, destinations, err := r.itemRecipes(ctx, s, id)
	if err != nil {
		return f, err
	}
	f.Recipes = recipes
	if productDestination != nil {
		destinations = []string{*productDestination}
	}
	f.ServiceAreaLabels = serviceAreaLabels(destinations, productDestination != nil)
	f.OtherLocations, err = r.itemOtherLocations(ctx, s, id)
	return f, err
}

func (r *Stock) itemRecipes(ctx context.Context, s scope, id string) ([]domain.ItemRecipeUse, []string, error) {
	rows, err := r.db(ctx).Query(ctx, `
		SELECT p.name,COALESCE(ri.consumption_unit,''),p.service_destination
		FROM product_recipe_items ri
		JOIN product_recipes pr ON pr.id=ri.recipe_id AND pr.organization_id=ri.organization_id AND pr.active
		JOIN products p ON p.id=pr.product_id AND p.organization_id=pr.organization_id AND p.active
		WHERE ri.organization_id=$1 AND ri.inventory_item_id=$2
		ORDER BY p.name`, s.OrganizationID, id)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	out := []domain.ItemRecipeUse{}
	var destinations []string
	for rows.Next() {
		var item domain.ItemRecipeUse
		var destination string
		if err := rows.Scan(&item.ProductName, &item.ConsumptionUnit, &destination); err != nil {
			return nil, nil, err
		}
		out = append(out, item)
		destinations = append(destinations, destination)
	}
	return out, destinations, rows.Err()
}

func (r *Stock) itemOtherLocations(ctx context.Context, s scope, id string) ([]domain.ItemLocationUse, error) {
	rows, err := r.db(ctx).Query(ctx, `
		SELECT l.id,l.name,ils.active,COALESCE(sb.quantity,0)::float8
		FROM inventory_location_settings ils
		JOIN locations l ON l.id=ils.location_id AND l.organization_id=ils.organization_id AND l.active
		LEFT JOIN stock_balances sb ON sb.organization_id=ils.organization_id AND sb.location_id=ils.location_id AND sb.inventory_item_id=ils.inventory_item_id
		WHERE ils.organization_id=$1 AND ils.inventory_item_id=$2 AND ils.location_id<>$3
		ORDER BY l.name`, s.OrganizationID, id, s.LocationID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.ItemLocationUse{}
	for rows.Next() {
		var item domain.ItemLocationUse
		var quantity float64
		if err := rows.Scan(&item.LocationID, &item.Name, &item.Active, &quantity); err != nil {
			return nil, err
		}
		item.Quantity = domain.FormatQuantity(quantity)
		out = append(out, item)
	}
	return out, rows.Err()
}

func (r *Stock) ItemPresentations(ctx context.Context, s scope, id string) ([]domain.ItemPresentation, error) {
	rows, err := r.db(ctx).Query(ctx, `
		SELECT ip.id,ip.presentation_type,ip.units_per_presentation::float8,pt.name,ip.is_default,
		       ip.presentation_type='unit' AND ip.units_per_presentation=1,
		       EXISTS(SELECT 1 FROM purchase_order_items x WHERE x.organization_id=ip.organization_id AND x.presentation_id=ip.id)
		       OR EXISTS(SELECT 1 FROM purchase_receipt_items x WHERE x.organization_id=ip.organization_id AND x.presentation_id=ip.id)
		       OR EXISTS(SELECT 1 FROM inventory_entries x WHERE x.organization_id=ip.organization_id AND x.presentation_id=ip.id)
		FROM inventory_presentations ip
		JOIN inventory_presentation_types pt ON pt.organization_id=ip.organization_id AND pt.code=ip.presentation_type
		WHERE ip.organization_id=$1 AND ip.inventory_item_id=$2 AND ip.active
		ORDER BY ip.presentation_type='unit' AND ip.units_per_presentation=1 DESC,ip.is_default DESC,pt.sort_order,ip.units_per_presentation`, s.OrganizationID, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.ItemPresentation{}
	for rows.Next() {
		var item domain.ItemPresentation
		var units float64
		if err := rows.Scan(&item.ID, &item.PresentationType, &units, &item.Name, &item.IsDefault, &item.IsBase, &item.Used); err != nil {
			return nil, err
		}
		item.UnitsPerPresentation = domain.FormatQuantity(units)
		out = append(out, item)
	}
	return out, rows.Err()
}

func (r *Stock) UnitTarget(ctx context.Context, s scope, code string) (domain.UnitChangeTarget, error) {
	out := domain.UnitChangeTarget{Code: code}
	err := r.db(ctx).QueryRow(ctx, `
		SELECT EXISTS(SELECT 1 FROM inventory_units WHERE organization_id=$1 AND code=$2),
		       COALESCE((SELECT name FROM inventory_units WHERE organization_id=$1 AND code=$2),$2),
		       COALESCE((SELECT family FROM inventory_measurement_units WHERE code=$2),''),
		       COALESCE((SELECT countable FROM inventory_units WHERE organization_id=$1 AND code=$2),false)`,
		s.OrganizationID, code).Scan(&out.Exists, &out.Name, &out.Family, &out.Countable)
	return out, err
}

// LocationsWithoutPermission lists the other active locations that keep the
// article and where the user lacks the permission: a company-wide change made
// from one location must not reach locations the user cannot manage.
func (r *Stock) LocationsWithoutPermission(ctx context.Context, s scope, id, permission string) ([]string, error) {
	rows, err := r.db(ctx).Query(ctx, `
		SELECT l.name
		FROM inventory_location_settings ils
		JOIN locations l ON l.id=ils.location_id AND l.organization_id=ils.organization_id AND l.active
		WHERE ils.organization_id=$1 AND ils.inventory_item_id=$2 AND ils.location_id<>$3
		  AND NOT EXISTS(
		    SELECT 1 FROM user_roles ur
		    JOIN roles ro ON ro.id=ur.role_id AND ro.organization_id=$1 AND ro.active
		    JOIN users u ON u.id=ur.user_id AND u.organization_id=ro.organization_id AND u.active
		    WHERE ur.user_id=$4 AND (ur.location_id=l.id OR ro.system_key='administrator')
		      AND $5 = ANY(ro.permissions))
		ORDER BY l.name`, s.OrganizationID, id, s.LocationID, s.UserID, permission)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			return nil, err
		}
		out = append(out, name)
	}
	return out, rows.Err()
}

// ChangeUnit relabels the article: quantities keep their numbers. Recipes that
// consume it in its own unit and manual entries move to the new code with it.
// Purchase presentations other than the base are hidden (never deleted, so
// documents keep them) and the base becomes the default.
func (r *Stock) ChangeUnit(ctx context.Context, s scope, id, from, to string) error {
	tag, err := r.db(ctx).Exec(ctx, `UPDATE inventory_items SET unit=$3,updated_at=now() WHERE organization_id=$1 AND id=$2 AND active`, s.OrganizationID, id, to)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return application.ErrNotFound
	}
	if _, err = r.db(ctx).Exec(ctx, `UPDATE product_recipe_items SET consumption_unit=$4 WHERE organization_id=$1 AND inventory_item_id=$2 AND consumption_unit=$3`, s.OrganizationID, id, from, to); err != nil {
		return err
	}
	if _, err = r.db(ctx).Exec(ctx, `UPDATE inventory_entries SET unit=$4 WHERE organization_id=$1 AND inventory_item_id=$2 AND unit=$3`, s.OrganizationID, id, from, to); err != nil {
		return err
	}
	// Two statements: the one-default index is checked row by row, so the old
	// default is cleared before the base takes it. Recreating a hidden
	// presentation in Compras reactivates the same row.
	if _, err = r.db(ctx).Exec(ctx, `
		UPDATE inventory_presentations
		SET active=(presentation_type='unit' AND units_per_presentation=1),is_default=false,updated_at=now()
		WHERE organization_id=$1 AND inventory_item_id=$2 AND (active OR is_default)`, s.OrganizationID, id); err != nil {
		return err
	}
	_, err = r.db(ctx).Exec(ctx, `
		INSERT INTO inventory_presentations(organization_id,inventory_item_id,presentation_type,units_per_presentation,active,is_default)
		VALUES($1,$2,'unit',1,true,true)
		ON CONFLICT (organization_id,inventory_item_id,presentation_type,units_per_presentation)
		DO UPDATE SET active=true,is_default=true,updated_at=now()`, s.OrganizationID, id)
	return err
}

func (r *Stock) SetLocationActive(ctx context.Context, s scope, id string, active bool) error {
	_, err := r.db(ctx).Exec(ctx, `
		INSERT INTO inventory_location_settings(organization_id,location_id,inventory_item_id,minimum_stock,reorder_point,optimal_stock,active)
		SELECT ii.organization_id,$3,ii.id,ii.minimum_stock,ii.minimum_stock,ii.minimum_stock,$4
		FROM inventory_items ii WHERE ii.organization_id=$1 AND ii.id=$2
		ON CONFLICT(location_id,inventory_item_id) DO UPDATE SET active=EXCLUDED.active,updated_at=now()`,
		s.OrganizationID, id, s.LocationID, active)
	return err
}

func (r *Stock) AssignableItems(ctx context.Context, s scope, query string, limit int) ([]domain.AssignableItem, error) {
	rows, err := r.db(ctx).Query(ctx, `
		SELECT ii.id,ii.product_id,COALESCE(p.name,ii.name),ii.unit,COALESCE(u.name,ii.unit),
		       here.inventory_item_id IS NOT NULL,
		       COALESCE((SELECT jsonb_agg(l.name ORDER BY l.name)
		         FROM inventory_location_settings o
		         JOIN locations l ON l.id=o.location_id AND l.organization_id=o.organization_id AND l.active
		         WHERE o.organization_id=ii.organization_id AND o.inventory_item_id=ii.id AND o.active AND o.location_id<>$2),'[]'::jsonb)
		FROM inventory_items ii
		LEFT JOIN products p ON p.id=ii.product_id AND p.organization_id=ii.organization_id
		LEFT JOIN inventory_units u ON u.organization_id=ii.organization_id AND u.code=ii.unit
		LEFT JOIN inventory_location_settings here ON here.organization_id=ii.organization_id AND here.location_id=$2 AND here.inventory_item_id=ii.id
		WHERE ii.organization_id=$1 AND ii.active
		  AND (p.id IS NULL OR (p.active AND p.quantity_control='inventory'))
		  AND COALESCE(here.active,false)=false
		  AND (p.name ILIKE $3 OR ii.name ILIKE $3)
		ORDER BY COALESCE(p.name,ii.name),ii.id
		LIMIT $4`, s.OrganizationID, s.LocationID, containsPattern(query), limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.AssignableItem{}
	for rows.Next() {
		var item domain.AssignableItem
		var locations []byte
		if err := rows.Scan(&item.InventoryItemID, &item.ProductID, &item.Name, &item.Unit, &item.UnitName, &item.InactiveHere, &locations); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(locations, &item.Locations); err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, rows.Err()
}

func (r *Stock) AuditItem(ctx context.Context, s scope, action, id string, metadata map[string]any) error {
	payload, err := json.Marshal(metadata)
	if err != nil {
		return err
	}
	_, err = r.db(ctx).Exec(ctx, `INSERT INTO audit_log(organization_id,location_id,user_id,action,entity_type,entity_id,metadata)
		VALUES($1,$2,NULLIF($3,'')::uuid,$4,'inventory_item',$5,$6::jsonb)`, s.OrganizationID, s.LocationID, s.UserID, action, id, string(payload))
	return err
}
