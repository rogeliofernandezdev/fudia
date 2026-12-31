package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/foods-platform/foods-backend/internal/modules/inventory/application"
	"github.com/foods-platform/foods-backend/internal/modules/inventory/domain"
	menucontracts "github.com/foods-platform/foods-backend/internal/modules/menu/contracts"
	"github.com/foods-platform/foods-backend/internal/platform/database"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"slices"
	"strings"
	"time"
)

type scope = requestscope.Scope
type Stock struct{ pool *pgxpool.Pool }

func NewStock(pool *pgxpool.Pool) *Stock                  { return &Stock{pool} }
func (r *Stock) db(ctx context.Context) database.Executor { return database.ExecutorFor(ctx, r.pool) }

// containsPattern builds an ILIKE pattern that matches the text literally:
// % and _ typed by the user are not wildcards. Backslash is PostgreSQL's
// default LIKE escape character.
func containsPattern(query string) string {
	escaped := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(strings.TrimSpace(query))
	return "%" + escaped + "%"
}
func stockError(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return application.ErrNotFound
	}
	return err
}

var _ application.StockRepository = (*Stock)(nil)

// hereStateSQL is the article's state in the location's list: the assignment
// flag, or active when a balance exists without assignment (older data), or
// NULL when the location does not use the article.
const hereStateSQL = `COALESCE(ils.active,CASE WHEN sb.inventory_item_id IS NOT NULL THEN true END)`

const stockValueSQL = `round(COALESCE(sb.quantity,0)*COALESCE(sb.average_unit_cost,0),4)::text`

const itemStockStatusSQL = `CASE
		         WHEN COALESCE(sb.quantity,0)<=0 THEN 'out'
		         WHEN COALESCE(ils.minimum_stock,ii.minimum_stock)>0 AND COALESCE(sb.quantity,0)<=COALESCE(ils.minimum_stock,ii.minimum_stock) THEN 'low'
		         ELSE 'ok'
		       END`

// itemStatusFilter selects the location's list by status: active (default),
// low (active with stock <= minimum), out (active with stock <= 0),
// inactive or all. The argument is the SQL placeholder holding the status.
func itemStatusFilter(arg string) string {
	return `(` + hereStateSQL + ` IS NOT NULL AND (` +
		arg + `='all' OR (` +
		arg + `='inactive' AND NOT ` + hereStateSQL + `) OR (` +
		arg + `='out' AND ` + hereStateSQL + ` AND COALESCE(sb.quantity,0)<=0) OR (` +
		arg + `='low' AND ` + hereStateSQL + ` AND COALESCE(sb.quantity,0)>0 AND COALESCE(ils.minimum_stock,ii.minimum_stock)>0 AND COALESCE(sb.quantity,0)<=COALESCE(ils.minimum_stock,ii.minimum_stock)) OR (` +
		arg + ` NOT IN ('all','inactive','out','low') AND ` + hereStateSQL + `)))`
}

// notInactiveHereSQL rejects articles deactivated in the location placeholder.
// Using an article not yet assigned assigns it through its stock movement.
func notInactiveHereSQL(location string) string {
	return `NOT EXISTS(SELECT 1 FROM inventory_location_settings here
	  WHERE here.organization_id=ii.organization_id AND here.location_id=` + location + `
	    AND here.inventory_item_id=ii.id AND NOT here.active)`
}

func (r *Stock) UnitExists(ctx context.Context, s scope, code string) (bool, error) {
	var valid bool
	err := r.db(ctx).QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM inventory_units WHERE organization_id=$1 AND code=$2)`, s.OrganizationID, code).Scan(&valid)
	return valid, err
}
func (r *Stock) UnitName(ctx context.Context, s scope, code string) (string, error) {
	var name string
	err := r.db(ctx).QueryRow(ctx, `SELECT name FROM inventory_units WHERE organization_id=$1 AND code=$2`, s.OrganizationID, code).Scan(&name)
	return name, err
}
func (r *Stock) PresentationRule(ctx context.Context, s scope, item, typeCode string) (domain.PresentationRule, error) {
	var rule domain.PresentationRule
	err := r.db(ctx).QueryRow(ctx, `SELECT EXISTS(
 SELECT 1 FROM inventory_items i JOIN inventory_presentation_types t ON t.organization_id=i.organization_id AND t.code=$3
 WHERE i.organization_id=$1 AND i.id=$2 AND (t.code='unit' OR EXISTS(SELECT 1 FROM inventory_unit_combinations c WHERE c.organization_id=i.organization_id AND c.unit=i.unit AND c.presentation_type=t.code))),
 COALESCE(u.countable,false),COALESCE(u.name,'')
 FROM (SELECT 1) one
 LEFT JOIN inventory_items i ON i.organization_id=$1 AND i.id=$2
 LEFT JOIN inventory_units u ON u.organization_id=i.organization_id AND u.code=i.unit`, s.OrganizationID, item, typeCode).Scan(&rule.Allowed, &rule.Countable, &rule.UnitName)
	return rule, err
}
func (r *Stock) EnsurePresentation(ctx context.Context, s scope, inventoryItemID, presentationType string, unitsPerPresentation float64) (string, error) {
	if _, err := r.db(ctx).Exec(ctx, `
		INSERT INTO inventory_presentations(
			organization_id,inventory_item_id,presentation_type,units_per_presentation,active
		)
		VALUES($1,$2,'unit',1,true)
		ON CONFLICT (organization_id,inventory_item_id,presentation_type,units_per_presentation)
		DO UPDATE SET active=true,updated_at=now()`,
		s.OrganizationID, inventoryItemID); err != nil {
		return "", err
	}
	var presentationID string
	err := r.db(ctx).QueryRow(ctx, `
		INSERT INTO inventory_presentations(
			organization_id,inventory_item_id,presentation_type,units_per_presentation,active
		)
		VALUES($1,$2,$3,$4,true)
		ON CONFLICT (organization_id,inventory_item_id,presentation_type,units_per_presentation)
		DO UPDATE SET active=true,updated_at=now()
		RETURNING id`,
		s.OrganizationID, inventoryItemID, presentationType, unitsPerPresentation).
		Scan(&presentationID)
	return presentationID, err
}
func (r *Stock) DefaultPresentation(ctx context.Context, s scope, item, id string) error {
	if _, err := r.db(ctx).Exec(ctx, `SELECT id FROM inventory_items WHERE organization_id=$1 AND id=$2 FOR UPDATE`, s.OrganizationID, item); err != nil {
		return err
	}
	if _, err := r.db(ctx).Exec(ctx, `UPDATE inventory_presentations SET is_default=false WHERE organization_id=$1 AND inventory_item_id=$2 AND is_default`, s.OrganizationID, item); err != nil {
		return err
	}
	tag, err := r.db(ctx).Exec(ctx, `UPDATE inventory_presentations SET is_default=true,updated_at=now() WHERE organization_id=$1 AND inventory_item_id=$2 AND id=$3 AND active`, s.OrganizationID, item, id)
	if err == nil && tag.RowsAffected() != 1 {
		return fmt.Errorf("presentation not found")
	}
	return err
}
func (r *Stock) LockBalance(ctx context.Context, s scope, inventoryItemID string) (domain.InventoryBalanceLock, error) {
	var out domain.InventoryBalanceLock
	if _, err := r.db(ctx).Exec(ctx, `
		INSERT INTO stock_balances(organization_id,location_id,inventory_item_id,quantity,average_unit_cost)
		SELECT $1,$2,ii.id,0,0
		FROM inventory_items ii
		WHERE ii.id=$3 AND ii.organization_id=$1 AND ii.active
		ON CONFLICT(location_id,inventory_item_id) DO NOTHING
	`, s.OrganizationID, s.LocationID, inventoryItemID); err != nil {
		return out, stockError(err)
	}
	err := r.db(ctx).QueryRow(ctx, `
		SELECT ii.product_id,COALESCE(p.name,ii.name),ii.unit,sb.quantity::float8,sb.average_unit_cost::float8
		FROM inventory_items ii
		LEFT JOIN products p ON p.id=ii.product_id AND p.organization_id=ii.organization_id
		JOIN stock_balances sb ON sb.organization_id=ii.organization_id AND sb.inventory_item_id=ii.id
		  AND sb.location_id=$2
		WHERE ii.id=$3 AND ii.organization_id=$1 AND ii.active
		FOR UPDATE OF sb,ii
	`, s.OrganizationID, s.LocationID, inventoryItemID).Scan(&out.ProductID, &out.Name, &out.Unit, &out.Quantity, &out.AverageUnitCost)
	return out, stockError(err)
}

// movementSourceLineSQL traduce la línea del evento: domain.TransactionSourceLine
// se identifica con la transacción que aplica el evento (pg_current_xact_id).
const movementSourceLineSQL = `CASE WHEN $15::text='` + domain.TransactionSourceLine + `' THEN 'tx:'||pg_current_xact_id()::text ELSE $15::text END`

const insertMovementSQL = `
		INSERT INTO stock_movements(
		  organization_id,location_id,product_id,inventory_item_id,movement_type,
		  quantity_delta,balance_after,source_type,source_id,note,created_by,
		  unit_cost,value_delta,balance_value_after,source_line
		)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,` + movementSourceLineSQL + `)
	`

// movementSourceEventConflict infiere stock_movements_source_event_idx (000170).
const movementSourceEventConflict = `ON CONFLICT (organization_id,source_type,source_id,source_line,inventory_item_id,movement_type)
		  WHERE source_line<>'' OR source_type NOT IN ('order','purchase_receipt','purchase_return')`

func movementUser(s scope) *string {
	if strings.TrimSpace(s.UserID) == "" {
		return nil
	}
	v := s.UserID
	return &v
}

// SaveMovement guarda un movimiento cuyo saldo ya se actualizó. Un evento de
// origen repetido viola stock_movements_source_event_idx y revierte la
// transacción entera, incluido ese saldo; los productores que pueden recibir
// la misma línea dos veces consultan antes MovementRecorded.
func (r *Stock) SaveMovement(ctx context.Context, s scope, m application.Movement) error {
	_, err := r.db(ctx).Exec(ctx, insertMovementSQL, s.OrganizationID, s.LocationID, m.ProductID, m.ItemID, m.Type, m.Delta, m.Balance, m.SourceType, m.SourceID, m.Note, movementUser(s), m.UnitCost, m.ValueDelta, m.BalanceValue, m.SourceLine)
	return err
}

// MovementRecorded indica si el evento de origen ya tiene su movimiento.
func (r *Stock) MovementRecorded(ctx context.Context, s scope, m application.Movement) (bool, error) {
	var recorded bool
	err := r.db(ctx).QueryRow(ctx, `
		SELECT EXISTS(SELECT 1 FROM stock_movements
		  WHERE organization_id=$1 AND source_type=$2 AND source_id=$3::uuid AND source_line=$4
		    AND inventory_item_id=$5::uuid AND movement_type=$6)`,
		s.OrganizationID, m.SourceType, m.SourceID, m.SourceLine, m.ItemID, m.Type).Scan(&recorded)
	return recorded, err
}
func (r *Stock) RetailCategoryAllowed(ctx context.Context, s scope, organizationID string, in domain.InventoryEntryInput) (bool, error) {
	var categoryAllowed bool
	err := r.db(ctx).QueryRow(ctx, `
			SELECT EXISTS(
				SELECT 1
				FROM menu_categories
				WHERE id=$1 AND organization_id=$2 AND active
			)`,
		in.NewProduct.CategoryID, organizationID,
	).Scan(&categoryAllowed)
	return categoryAllowed, stockError(err)
}
func (r *Stock) CreateRetailProduct(ctx context.Context, s scope, organizationID string, in domain.InventoryEntryInput) (string, string, string, error) {
	var productID string
	var result domain.InventoryCatalogCreateResult
	err := r.db(ctx).QueryRow(ctx, `
			INSERT INTO products(organization_id,category_id,sku,name,description,price,active,product_type,quantity_control,service_destination)
			VALUES($1,$2,COALESCE(NULLIF($3,''),'PROD-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,8))),$4,$5,$6,true,'retail','inventory','direct')
			RETURNING id,sku,name`,
		organizationID, in.NewProduct.CategoryID, in.NewProduct.SKU,
		in.NewProduct.Name, in.NewProduct.Description, in.NewProduct.Price,
	).Scan(&productID, &result.SKU, &result.Name)
	if err == nil {
		// Una categoría de Carta que recibe mercadería pasa a «both»: el uso se amplía, no se bloquea.
		_, err = r.db(ctx).Exec(ctx, `UPDATE menu_categories SET product_scope='both'
			WHERE organization_id=$1 AND id=$2 AND product_scope='prepared'`,
			organizationID, in.NewProduct.CategoryID)
	}
	return productID, result.SKU, result.Name, err
}
func (r *Stock) LinkRetailProduct(ctx context.Context, s scope, organizationID string, productID string, in domain.InventoryEntryInput, result domain.InventoryCatalogCreateResult) (string, string, error) {
	err := r.db(ctx).QueryRow(ctx, `
			INSERT INTO inventory_items(
				organization_id,sku,name,unit,minimum_stock,active,product_id
			)
			VALUES($1,'SELL-'||upper(substr(replace($2::text,'-',''),1,12)),$3,$4,$5,true,$2::uuid)
			RETURNING id,unit`,
		organizationID, productID, result.Name, in.Unit, in.MinimumStockValue(),
	).Scan(&result.InventoryItemID, &result.Unit)
	return result.InventoryItemID, result.Unit, err
}
func (r *Stock) CreateIngredient(ctx context.Context, s scope, organizationID string, in domain.InventoryEntryInput, result domain.InventoryCatalogCreateResult) (string, string, string, error) {
	err := r.db(ctx).QueryRow(ctx, `
			INSERT INTO inventory_items(
				organization_id,sku,name,unit,minimum_stock,active
			)
			VALUES(
				$1,
				'ING-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)),
				$2,$3,$4,true
			)
			RETURNING id,sku,unit`,
		organizationID, result.Name, in.Unit, in.MinimumStockValue(),
	).Scan(&result.InventoryItemID, &result.SKU, &result.Unit)
	return result.InventoryItemID, result.SKU, result.Unit, err
}
func (r *Stock) LockEntryItem(ctx context.Context, s scope, in domain.InventoryEntryInput) (string, string, string, string, *string, *string, error) {
	var inventoryItemID string
	var itemSKU string
	var itemName string
	var inventoryUnit string
	var linkedProductID *string
	var quantityControl *string
	err := r.db(ctx).QueryRow(ctx, `
			SELECT ii.id,ii.sku,COALESCE(p.name,ii.name),ii.unit,p.id,p.quantity_control
			FROM inventory_items ii
			LEFT JOIN products p
			  ON p.id=ii.product_id AND p.organization_id=ii.organization_id
			WHERE ii.id=$1
			  AND ii.organization_id=$2
			  AND ii.active
			  AND (p.id IS NULL OR p.active)
			  AND `+notInactiveHereSQL("$3")+`
			FOR UPDATE OF ii`,
		in.InventoryItemID, s.OrganizationID, s.LocationID,
	).Scan(&inventoryItemID, &itemSKU, &itemName, &inventoryUnit, &linkedProductID, &quantityControl)
	return inventoryItemID, itemSKU, itemName, inventoryUnit, linkedProductID, quantityControl, stockError(err)
}
func (r *Stock) LockEntryProduct(ctx context.Context, s scope, in domain.InventoryEntryInput) (string, string, string, string, error) {
	var existingProductID string
	var itemSKU string
	var itemName string
	var quantityControl string
	err := r.db(ctx).QueryRow(ctx, `
			SELECT id,sku,name,quantity_control
			FROM products
			WHERE id=$1 AND organization_id=$2 AND active
			FOR UPDATE`, in.ProductID, s.OrganizationID).
		Scan(&existingProductID, &itemSKU, &itemName, &quantityControl)
	return existingProductID, itemSKU, itemName, quantityControl, stockError(err)
}
func (r *Stock) LinkEntryProduct(ctx context.Context, s scope, in domain.InventoryEntryInput, existingProductID string, itemName string) (string, string, error) {
	var inventoryItemID string
	var inventoryUnit string
	err := r.db(ctx).QueryRow(ctx, `
			INSERT INTO inventory_items(
				organization_id,sku,name,unit,minimum_stock,active,product_id
			)
			VALUES($1,'SELL-'||upper(substr(replace($2::text,'-',''),1,12)),$3,$4,COALESCE($5::numeric,0),true,$2::uuid)
			ON CONFLICT (organization_id,product_id) WHERE product_id IS NOT NULL
			DO UPDATE SET
				name=EXCLUDED.name,
				minimum_stock=COALESCE($5::numeric,inventory_items.minimum_stock),
				active=true,
				updated_at=now()
			RETURNING id,unit`,
		s.OrganizationID, existingProductID, itemName, in.Unit, in.MinimumStock,
	).Scan(&inventoryItemID, &inventoryUnit)
	return inventoryItemID, inventoryUnit, stockError(err)
}
func (r *Stock) EntryLocationSettings(ctx context.Context, s scope, inventoryItemID string, in domain.InventoryEntryInput) (int64, error) {
	tag, err := r.db(ctx).Exec(ctx, `
		INSERT INTO inventory_location_settings(organization_id,location_id,inventory_item_id,minimum_stock,reorder_point,optimal_stock)
		VALUES($1,$2,$3,$4,$4,$4)
		ON CONFLICT(location_id,inventory_item_id) DO UPDATE SET minimum_stock=EXCLUDED.minimum_stock,
		  reorder_point=GREATEST(inventory_location_settings.reorder_point,EXCLUDED.minimum_stock),
		  optimal_stock=GREATEST(inventory_location_settings.optimal_stock,EXCLUDED.minimum_stock),updated_at=now()
	`, s.OrganizationID, s.LocationID, inventoryItemID, in.MinimumStockValue())
	return tag.RowsAffected(), stockError(err)
}
func (r *Stock) EnsureEntryBalance(ctx context.Context, s scope, inventoryItemID string) (int64, error) {
	tag, err := r.db(ctx).Exec(ctx, `
		INSERT INTO stock_balances(organization_id,location_id,inventory_item_id,quantity)
		VALUES($1,$2,$3,0)
		ON CONFLICT (location_id,inventory_item_id) DO NOTHING`,
		s.OrganizationID, s.LocationID, inventoryItemID)
	return tag.RowsAffected(), stockError(err)
}
func (r *Stock) LockEntryBalance(ctx context.Context, s scope, inventoryItemID string) (float64, float64, error) {
	var current float64
	var averageCost float64
	err := r.db(ctx).QueryRow(ctx, `
		SELECT quantity::float8,average_unit_cost::float8
		FROM stock_balances
		WHERE organization_id=$1 AND location_id=$2 AND inventory_item_id=$3
		FOR UPDATE`, s.OrganizationID, s.LocationID, inventoryItemID).Scan(&current, &averageCost)
	return current, averageCost, stockError(err)
}
func (r *Stock) CreateEntry(ctx context.Context, s scope, productID *string, inventoryItemID string, in domain.InventoryEntryInput, presentationID string) (string, error) {
	var entryID string
	err := r.db(ctx).QueryRow(ctx, `
		INSERT INTO inventory_entries(
			organization_id,location_id,product_id,inventory_item_id,
			quantity,unit,presentation_id,presentation_type,units_per_presentation,note,created_by
		)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
		RETURNING id`,
		s.OrganizationID, s.LocationID, productID, inventoryItemID,
		in.Quantity, in.Unit, presentationID, in.PresentationType,
		in.UnitsPerPresentation, in.Note, s.UserID).Scan(&entryID)
	return entryID, stockError(err)
}
func (r *Stock) AdjustmentReasons(ctx context.Context, movementType string) ([]domain.AdjustmentReasonView, error) {
	rows, err := r.db(ctx).Query(ctx, `
		SELECT code, movement_type, label, requires_observation
		FROM inventory_adjustment_reasons
		WHERE active
		  AND ($1 = '' OR movement_type = $1)
		ORDER BY movement_type, sort_order, code`, movementType)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []domain.AdjustmentReasonView{}
	for rows.Next() {
		var item domain.AdjustmentReasonView
		if err := rows.Scan(&item.Code, &item.MovementType, &item.Label, &item.RequiresObservation); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}
func (r *Stock) AdjustmentReason(ctx context.Context, movementType, code string) (domain.AdjustmentReasonView, error) {
	var item domain.AdjustmentReasonView
	err := r.db(ctx).QueryRow(ctx, `
		SELECT code, movement_type, label, requires_observation
		FROM inventory_adjustment_reasons
		WHERE active AND movement_type = $1 AND code = $2`, movementType, code).
		Scan(&item.Code, &item.MovementType, &item.Label, &item.RequiresObservation)
	return item, stockError(err)
}
func (r *Stock) LockAdjustmentItem(ctx context.Context, s scope, in domain.InventoryAdjustmentInput) (*string, string, string, error) {
	var productID *string
	var itemName string
	var unit string
	err := r.db(ctx).QueryRow(ctx, `
		SELECT ii.product_id,COALESCE(p.name,ii.name),ii.unit
		FROM inventory_items ii
		LEFT JOIN products p
		  ON p.id=ii.product_id AND p.organization_id=ii.organization_id
		WHERE ii.id=$1 AND ii.organization_id=$2 AND ii.active
		  AND (p.id IS NULL OR p.active)
		  AND `+notInactiveHereSQL("$3")+`
		FOR UPDATE OF ii`, in.InventoryItemID, s.OrganizationID, s.LocationID).
		Scan(&productID, &itemName, &unit)
	return productID, itemName, unit, stockError(err)
}
func (r *Stock) EnsureAdjustmentBalance(ctx context.Context, s scope, in domain.InventoryAdjustmentInput) (int64, error) {
	tag, err := r.db(ctx).Exec(ctx, `
		INSERT INTO stock_balances(organization_id,location_id,inventory_item_id,quantity)
		VALUES($1,$2,$3,0)
		ON CONFLICT (location_id,inventory_item_id) DO NOTHING`,
		s.OrganizationID, s.LocationID, in.InventoryItemID)
	return tag.RowsAffected(), stockError(err)
}
func (r *Stock) LockAdjustmentBalance(ctx context.Context, s scope, in domain.InventoryAdjustmentInput) (float64, float64, error) {
	var stockBefore float64
	var averageCost float64
	err := r.db(ctx).QueryRow(ctx, `
		SELECT quantity::float8,average_unit_cost::float8
		FROM stock_balances
		WHERE organization_id=$1 AND location_id=$2 AND inventory_item_id=$3
		FOR UPDATE`, s.OrganizationID, s.LocationID, in.InventoryItemID).Scan(&stockBefore, &averageCost)
	return stockBefore, averageCost, stockError(err)
}
func (r *Stock) UpdateAdjustmentBalance(ctx context.Context, s scope, in domain.InventoryAdjustmentInput, stockAfter float64, newAverage float64) (int64, error) {
	tag, err := r.db(ctx).Exec(ctx, `
		UPDATE stock_balances
		SET quantity=$4,average_unit_cost=$5,updated_at=now()
		WHERE organization_id=$1 AND location_id=$2 AND inventory_item_id=$3`,
		s.OrganizationID, s.LocationID, in.InventoryItemID, stockAfter, newAverage)
	return tag.RowsAffected(), stockError(err)
}
func (r *Stock) CreateAdjustment(ctx context.Context, s scope, in domain.InventoryAdjustmentInput, stockBefore, stockAfter, costBefore, costAfter float64) (string, time.Time, error) {
	var adjustmentID string
	var createdAt time.Time
	err := r.db(ctx).QueryRow(ctx, `
		INSERT INTO inventory_adjustments(
			organization_id,location_id,inventory_item_id,movement_type,reason,
			quantity,stock_before,stock_after,cost_before,cost_after,observation,created_by
		)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
		RETURNING id,created_at`,
		s.OrganizationID, s.LocationID, in.InventoryItemID, in.MovementType, in.Reason,
		in.Quantity, stockBefore, stockAfter, costBefore, costAfter, in.Observation, s.UserID).
		Scan(&adjustmentID, &createdAt)
	return adjustmentID, createdAt, stockError(err)
}
func (r *Stock) Items(ctx context.Context, s scope, f application.StockFilter) (application.ItemsPage, error) {
	out := application.ItemsPage{Page: f.Page, PageSize: f.Size}
	page, size := f.Page, f.Size
	search := containsPattern(f.Query)
	var total int
	if err := r.db(ctx).QueryRow(ctx, `
		SELECT count(*)
		FROM inventory_items ii
		LEFT JOIN products p
		  ON p.id=ii.product_id AND p.organization_id=ii.organization_id
		LEFT JOIN inventory_location_settings ils
		  ON ils.organization_id=ii.organization_id AND ils.location_id=$3 AND ils.inventory_item_id=ii.id
		LEFT JOIN stock_balances sb
		  ON sb.organization_id=ii.organization_id AND sb.location_id=$3 AND sb.inventory_item_id=ii.id
		WHERE ii.organization_id=$1 AND ii.active
		  AND `+itemStatusFilter("$4")+`
		  AND (p.name ILIKE $2 OR ii.name ILIKE $2 OR p.sku ILIKE $2 OR ii.sku ILIKE $2)`,
		s.OrganizationID, search, s.LocationID, f.Status).Scan(&total); err != nil {
		return out, err
	}
	rows, err := r.db(ctx).Query(ctx, `
		WITH page_items AS (
		SELECT ii.id,p.id AS product_id,COALESCE(p.sku,ii.sku) AS sku,COALESCE(p.name,ii.name) AS name,
		       CASE WHEN p.id IS NULL THEN 'ingredient' ELSE 'product' END AS kind,
		       c.name AS category_name,`+hereStateSQL+` AS active,ii.unit,COALESCE(u.countable,false) AS countable,
		       COALESCE(sb.quantity,0)::text AS quantity,
		       COALESCE(ils.minimum_stock,ii.minimum_stock)::text AS minimum_stock,
		       COALESCE(ils.reorder_point,COALESCE(ils.minimum_stock,ii.minimum_stock))::text AS reorder_point,
		       COALESCE(ils.optimal_stock,COALESCE(ils.reorder_point,COALESCE(ils.minimum_stock,ii.minimum_stock)))::text AS optimal_stock,
		       COALESCE(sb.average_unit_cost,0)::text AS average_unit_cost,
		       `+stockValueSQL+` AS stock_value,`+itemStockStatusSQL+` AS status,
		       COALESCE(sb.updated_at,ii.updated_at) AS updated_at,p.service_destination
		FROM inventory_items ii
		LEFT JOIN products p
		  ON p.id=ii.product_id AND p.organization_id=ii.organization_id
		LEFT JOIN menu_categories c
		  ON c.id=p.category_id AND c.organization_id=p.organization_id
		LEFT JOIN inventory_units u
		  ON u.organization_id=ii.organization_id AND u.code=ii.unit
		LEFT JOIN stock_balances sb
		  ON sb.organization_id=ii.organization_id
		 AND sb.location_id=$2
		 AND sb.inventory_item_id=ii.id
		LEFT JOIN inventory_location_settings ils
		  ON ils.organization_id=ii.organization_id
		 AND ils.location_id=$2
		 AND ils.inventory_item_id=ii.id
		WHERE ii.organization_id=$1 AND ii.active
		  AND `+itemStatusFilter("$6")+`
		  AND (p.name ILIKE $3 OR ii.name ILIKE $3 OR p.sku ILIKE $3 OR ii.sku ILIKE $3)
		ORDER BY active DESC,name,ii.id
		LIMIT $4 OFFSET $5
		), recipe_areas AS (
		  SELECT ri.inventory_item_id,array_agg(DISTINCT p.service_destination) AS destinations
		  FROM page_items pi
		  JOIN product_recipe_items ri ON ri.organization_id=$1 AND ri.inventory_item_id=pi.id
		  JOIN product_recipes pr ON pr.organization_id=ri.organization_id AND pr.id=ri.recipe_id AND pr.active
		  JOIN products p ON p.organization_id=pr.organization_id AND p.id=pr.product_id AND p.active
		  WHERE pi.product_id IS NULL
		  GROUP BY ri.inventory_item_id
		)
		SELECT pi.id,pi.product_id,pi.sku,pi.name,pi.kind,pi.category_name,pi.active,pi.unit,pi.countable,
		       pi.quantity,pi.minimum_stock,pi.reorder_point,pi.optimal_stock,pi.average_unit_cost,pi.stock_value,
		       pi.status,pi.updated_at,CASE WHEN pi.product_id IS NOT NULL THEN ARRAY[pi.service_destination]
		          ELSE COALESCE(ra.destinations,ARRAY[]::text[]) END
		FROM page_items pi LEFT JOIN recipe_areas ra ON ra.inventory_item_id=pi.id
		ORDER BY pi.active DESC,pi.name,pi.id`,
		s.OrganizationID, s.LocationID, search, size, (page-1)*size, f.Status)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	items := []domain.InventoryItemView{}
	for rows.Next() {
		var item domain.InventoryItemView
		var destinations []string
		if err := rows.Scan(
			&item.InventoryItemID, &item.ProductID, &item.SKU, &item.Name, &item.Kind,
			&item.CategoryName, &item.Active, &item.Unit, &item.UnitCountable, &item.Quantity, &item.MinimumStock,
			&item.ReorderPoint, &item.OptimalStock, &item.AverageUnitCost, &item.StockValue,
			&item.Status, &item.UpdatedAt, &destinations,
		); err != nil {
			return out, err
		}
		item.ServiceAreaLabels = serviceAreaLabels(destinations, item.ProductID != nil)
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	out.Items = items
	out.Total = total
	return out, rows.Err()
}

func serviceAreaLabels(destinations []string, isProduct bool) []string {
	labels := make([]string, 0, len(destinations))
	for _, option := range menucontracts.ServiceDestinations {
		value := option["value"]
		if (isProduct || value == "kitchen" || value == "bar") && slices.Contains(destinations, value) {
			labels = append(labels, option["shortLabel"])
		}
	}
	return labels
}

func (r *Stock) Products(ctx context.Context, s scope, f application.StockFilter) (application.ProductsPage, error) {
	out := application.ProductsPage{Page: f.Page, PageSize: f.Size}
	page, size := f.Page, f.Size
	search := containsPattern(f.Query)
	rows, err := r.db(ctx).Query(ctx, `
		SELECT ii.id,p.id,COALESCE(p.sku,ii.sku),COALESCE(p.name,ii.name),
		       CASE WHEN p.id IS NULL THEN 'ingredient' ELSE 'product' END,
		       c.name,p.quantity_control,ii.unit,COALESCE(u.name,ii.unit),COALESCE(sb.quantity,0)::text,
		       COALESCE(ils.minimum_stock,ii.minimum_stock)::text,
		       COALESCE(ils.reorder_point,COALESCE(ils.minimum_stock,ii.minimum_stock))::text,
		       COALESCE(ils.optimal_stock,COALESCE(ils.reorder_point,COALESCE(ils.minimum_stock,ii.minimum_stock)))::text,
		       COALESCE(sb.average_unit_cost,0)::text,
		       COALESCE((
		         SELECT jsonb_agg(
		           jsonb_build_object(
		             'id',ip.id,
		             'presentationType',ip.presentation_type,
			             'unitsPerPresentation',ip.units_per_presentation::text,
			             'name',pt.name,
			             'isDefault',ip.is_default
		           )
		           ORDER BY
		             ip.is_default DESC,pt.sort_order,
		             ip.units_per_presentation
		         )
		         FROM inventory_presentations ip
			         JOIN inventory_presentation_types pt ON pt.organization_id=ip.organization_id AND pt.code=ip.presentation_type
		         WHERE ip.organization_id=ii.organization_id
		           AND ip.inventory_item_id=ii.id
		           AND ip.active
		       ),'[]'::jsonb),
		       count(*) OVER()
		FROM inventory_items ii
		LEFT JOIN products p
		  ON p.id=ii.product_id AND p.organization_id=ii.organization_id
		LEFT JOIN menu_categories c
		  ON c.id=p.category_id AND c.organization_id=p.organization_id
		LEFT JOIN inventory_units u
		  ON u.organization_id=ii.organization_id AND u.code=ii.unit
		LEFT JOIN stock_balances sb
		  ON sb.organization_id=ii.organization_id
		 AND sb.location_id=$2
		 AND sb.inventory_item_id=ii.id
		LEFT JOIN inventory_location_settings ils
		  ON ils.organization_id=ii.organization_id
		 AND ils.location_id=$2
		 AND ils.inventory_item_id=ii.id
		WHERE ii.organization_id=$1
		  AND ii.active
		  AND ($6<>'location' OR COALESCE(`+hereStateSQL+`,false))
		  AND (p.id IS NULL OR (
		    p.active
		    AND p.quantity_control='inventory'
		    AND NOT EXISTS (
		      SELECT 1
		      FROM menu_combos mc
		      WHERE mc.product_id=p.id AND mc.organization_id=p.organization_id
		    )
		  ))
		  AND (p.name ILIKE $3 OR ii.name ILIKE $3 OR p.sku ILIKE $3 OR ii.sku ILIKE $3)
		ORDER BY COALESCE(p.name,ii.name),ii.id
		LIMIT $4 OFFSET $5`, s.OrganizationID, s.LocationID, search, size, (page-1)*size, f.Scope)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	items := []domain.InventoryProductOption{}
	total := 0
	for rows.Next() {
		var item domain.InventoryProductOption
		var presentationsJSON []byte
		if err := rows.Scan(
			&item.ID, &item.ProductID, &item.SKU, &item.Name, &item.Kind, &item.CategoryName,
			&item.QuantityControl, &item.Unit, &item.UnitName, &item.Quantity, &item.MinimumStock,
			&item.ReorderPoint, &item.OptimalStock, &item.AverageUnitCost, &presentationsJSON, &total,
		); err != nil {
			return out, err
		}
		if err := json.Unmarshal(presentationsJSON, &item.Presentations); err != nil {
			return out, err
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	out.Items = items
	out.Total = total
	return out, rows.Err()
}
func (r *Stock) Movements(ctx context.Context, s scope, f application.StockFilter) (application.MovementsPage, error) {
	out := application.MovementsPage{Page: f.Page, PageSize: f.Size}
	page, size := f.Page, f.Size
	inventoryItemID, productID, movementType, sourceType, from, to := database.UUIDArg(f.InventoryItemID), database.UUIDArg(f.ProductID), f.MovementType, f.SourceType, f.From, f.To
	where := `sm.organization_id=$1 AND sm.location_id=$2
	  AND ($3::uuid IS NULL OR sm.inventory_item_id=$3::uuid)
	  AND ($4::uuid IS NULL OR sm.product_id=$4::uuid)
	  AND ($5='' OR sm.movement_type=$5)
	  AND ($6='' OR sm.source_type=$6)
	  AND ($7='' OR sm.created_at >= ($7::date::timestamp AT TIME ZONE (SELECT timezone FROM locations WHERE id=$2 AND organization_id=$1)))
	  AND ($8='' OR sm.created_at < (($8::date + interval '1 day')::timestamp AT TIME ZONE (SELECT timezone FROM locations WHERE id=$2 AND organization_id=$1)))`
	var total int
	if err := r.db(ctx).QueryRow(ctx, "SELECT count(*) FROM stock_movements sm WHERE "+where, s.OrganizationID, s.LocationID, inventoryItemID, productID, movementType, sourceType, from, to).Scan(&total); err != nil {
		return out, err
	}
	rows, err := r.db(ctx).Query(ctx, `
		SELECT sm.id,sm.inventory_item_id,sm.product_id,COALESCE(p.name,ii.name),
		       COALESCE(u.name,ii.unit),
		       sm.movement_type,ia.movement_type,ia.reason,iar.label,sm.quantity_delta::text,
		       COALESCE(ia.stock_before,sm.balance_after-sm.quantity_delta)::text,sm.balance_after::text,
		       sm.unit_cost::text,sm.value_delta::text,sm.balance_value_after::text,
		       sm.source_type,sm.source_id,
		       -- Readable references: document codes generated by the database are internal.
		       COALESCE(
		         CASE
		           WHEN sm.source_type='order' THEN (
		             SELECT 'Pedido · '||CASE o.channel
		               -- Los nombres de mesa suelen traer su propio prefijo («Mesa 1»):
		               -- solo se antepone «Mesa» cuando el nombre no lo incluye.
		               WHEN 'salon' THEN COALESCE(CASE WHEN tb.name ILIKE 'mesa%' THEN tb.name ELSE 'Mesa '||tb.name END,'Salón')
		               WHEN 'mostrador' THEN 'Mostrador'
		               WHEN 'recojo' THEN 'Recojo en local'
		               WHEN 'delivery' THEN 'Delivery'
		               WHEN 'whatsapp' THEN 'WhatsApp'
		               ELSE 'Venta' END
		             FROM orders o
		             LEFT JOIN tables tb ON tb.id=o.table_id AND tb.organization_id=o.organization_id
		             WHERE o.id=sm.source_id AND o.organization_id=sm.organization_id)
		           WHEN sm.source_type='inventory_entry' THEN 'Entrada manual'
		           WHEN sm.source_type='inventory_adjustment' THEN 'Ajuste de inventario'
		           WHEN sm.source_type='purchase_receipt' THEN (
		             SELECT 'Recepción de compra · '||sp.name FROM purchase_receipts pr
		             JOIN purchase_orders po ON po.id=pr.purchase_order_id AND po.organization_id=pr.organization_id
		             JOIN suppliers sp ON sp.id=po.supplier_id AND sp.organization_id=po.organization_id
		             WHERE pr.id=sm.source_id AND pr.organization_id=sm.organization_id)
		           WHEN sm.source_type='purchase_return' THEN (
		             SELECT CASE pr.kind WHEN 'receipt_correction' THEN 'Corrección de compra · ' ELSE 'Devolución de compra · ' END||sp.name
		             FROM purchase_returns pr
		             JOIN purchase_orders po ON po.id=pr.purchase_order_id AND po.organization_id=pr.organization_id
		             JOIN suppliers sp ON sp.id=po.supplier_id AND sp.organization_id=po.organization_id
		             WHERE pr.id=sm.source_id AND pr.organization_id=sm.organization_id)
		           WHEN sm.source_type='inventory_transfer' THEN (
		             SELECT 'Transferencia · '||fl.name||' → '||tl.name FROM inventory_transfers t
		             JOIN locations fl ON fl.id=t.from_location_id AND fl.organization_id=t.organization_id
		             JOIN locations tl ON tl.id=t.to_location_id AND tl.organization_id=t.organization_id
		             WHERE t.id=sm.source_id AND t.organization_id=sm.organization_id)
		           WHEN sm.source_type='kitchen_batch' THEN (
		             SELECT 'Lote · '||p.name FROM kitchen_batches kb
		             JOIN products p ON p.id=kb.product_id AND p.organization_id=kb.organization_id
		             WHERE kb.id=sm.source_id AND kb.organization_id=sm.organization_id)
		         END,'Referencia no disponible'),
		       sm.note,COALESCE(u2.full_name,'Usuario no disponible'),sm.created_at
		FROM stock_movements sm
		JOIN inventory_items ii ON ii.id=sm.inventory_item_id AND ii.organization_id=sm.organization_id
		LEFT JOIN products p ON p.id=sm.product_id AND p.organization_id=sm.organization_id
		LEFT JOIN inventory_adjustments ia ON ia.id=sm.source_id AND ia.organization_id=sm.organization_id AND sm.source_type='inventory_adjustment'
		LEFT JOIN inventory_adjustment_reasons iar ON iar.code=ia.reason AND iar.movement_type=ia.movement_type
		LEFT JOIN inventory_units u ON u.organization_id=ii.organization_id AND u.code=ii.unit
		LEFT JOIN users u2 ON u2.id=sm.created_by
		WHERE `+where+`
		ORDER BY sm.created_at DESC,sm.sequence_number DESC LIMIT $9 OFFSET $10`,
		s.OrganizationID, s.LocationID, inventoryItemID, productID, movementType, sourceType, from, to, size, (page-1)*size)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	items := []domain.InventoryMovementView{}
	for rows.Next() {
		var item domain.InventoryMovementView
		if err := rows.Scan(
			&item.ID, &item.InventoryItemID, &item.ProductID, &item.ItemName, &item.UnitName, &item.MovementType, &item.AdjustmentType, &item.Reason, &item.ReasonLabel,
			&item.QuantityDelta, &item.BalanceBefore, &item.BalanceAfter, &item.UnitCost, &item.ValueDelta, &item.BalanceValueAfter,
			&item.SourceType, &item.SourceID, &item.SourceReference, &item.Note, &item.CreatedByName, &item.CreatedAt,
		); err != nil {
			return out, err
		}
		items = append(items, item)
	}
	out.Items = items
	out.Total = total
	return out, rows.Err()
}

func (r *Stock) SaveBalance(ctx context.Context, s scope, itemID string, quantity, averageCost float64) (int64, error) {
	tag, err := r.db(ctx).Exec(ctx, `UPDATE stock_balances SET quantity=$4,average_unit_cost=$5,updated_at=now() WHERE organization_id=$1 AND location_id=$2 AND inventory_item_id=$3`, s.OrganizationID, s.LocationID, itemID, quantity, averageCost)
	return tag.RowsAffected(), err
}
