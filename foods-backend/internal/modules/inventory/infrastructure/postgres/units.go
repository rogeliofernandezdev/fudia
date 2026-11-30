package postgres

import (
	"context"
	"errors"
	"github.com/foods-platform/foods-backend/internal/modules/inventory/application"
	"github.com/foods-platform/foods-backend/internal/modules/inventory/domain"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

type UnitRepository struct{ db *pgxpool.Pool }

func NewUnits(db *pgxpool.Pool) *UnitRepository { return &UnitRepository{db} }

var _ application.UnitRepository = (*UnitRepository)(nil)

func (r *UnitRepository) List(ctx context.Context, organizationID string) ([]domain.Unit, error) {
	rows, err := r.db.Query(ctx, `SELECT u.id,u.code,u.name,u.countable,
	 COALESCE(m.family,'custom'),COALESCE(m.family_label,'Otras unidades'),COALESCE(m.reference_factor,1)::text,
	 COALESCE(m.inventory_default,false),COALESCE(m.recipe_default,false)
	 FROM inventory_units u LEFT JOIN inventory_measurement_units m ON m.code=u.code
	 WHERE u.organization_id=$1 ORDER BY u.sort_order,u.name,u.code`, organizationID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []domain.Unit{}
	for rows.Next() {
		var item domain.Unit
		if err = rows.Scan(&item.ID, &item.Code, &item.Name, &item.Countable, &item.Family, &item.FamilyLabel, &item.ReferenceFactor, &item.InventoryDefault, &item.RecipeDefault); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}
func (r *UnitRepository) Create(ctx context.Context, s requestscope.Scope, in domain.UnitInput) (domain.Unit, error) {
	var out domain.Unit
	tx, err := r.db.Begin(ctx)
	if err != nil {
		return out, err
	}
	defer tx.Rollback(ctx)
	// Serialize unit creation per organization so two equal names (or two
	// equal derived codes) cannot pass the checks together.
	if _, err = tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('inventory_units:'||$1::uuid::text,0))`, s.OrganizationID); err != nil {
		return out, err
	}
	rows, err := tx.Query(ctx, `SELECT code,name FROM inventory_units WHERE organization_id=$1`, s.OrganizationID)
	if err != nil {
		return out, err
	}
	codes, nameKey := map[string]bool{}, domain.UnitNameKey(in.Name)
	nameTaken := false
	for rows.Next() {
		var code, name string
		if err = rows.Scan(&code, &name); err != nil {
			rows.Close()
			return out, err
		}
		codes[code] = true
		nameTaken = nameTaken || domain.UnitNameKey(name) == nameKey
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return out, err
	}
	if nameTaken {
		return out, application.ErrUnitNameTaken
	}
	code := domain.UniqueUnitCode(in.Code, func(code string) bool { return codes[code] })
	err = tx.QueryRow(ctx, `INSERT INTO inventory_units(organization_id,code,name,sort_order) VALUES($1,$2,$3,1000) RETURNING id,code,name`, s.OrganizationID, code, in.Name).Scan(&out.ID, &out.Code, &out.Name)
	if err != nil {
		var dbErr *pgconn.PgError
		if errors.As(err, &dbErr) && dbErr.Code == "23505" {
			return out, application.ErrUnitConflict
		}
		return out, err
	}
	if _, err = tx.Exec(ctx, `INSERT INTO inventory_unit_combinations(organization_id,unit,presentation_type) SELECT organization_id,$2,code FROM inventory_presentation_types WHERE organization_id=$1 AND code IN ('package','box')`, s.OrganizationID, out.Code); err != nil {
		return out, application.ErrUnitPresentations
	}
	if _, err = tx.Exec(ctx, `INSERT INTO audit_log(organization_id,location_id,user_id,action,entity_type,entity_id,metadata) VALUES($1,$2,$3,'inventory_unit.created','inventory_unit',$4,jsonb_build_object('code',$5::text,'name',$6::text))`, s.OrganizationID, s.LocationID, s.UserID, out.ID, out.Code, out.Name); err != nil {
		return out, err
	}
	if err = tx.Commit(ctx); err != nil {
		return out, err
	}
	out.Family, out.FamilyLabel, out.ReferenceFactor = "custom", "Otras unidades", "1"
	return out, nil
}
