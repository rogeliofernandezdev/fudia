package postgres

import (
	"context"
	"encoding/json"
	"github.com/foods-platform/foods-backend/internal/modules/attendance/application"
	"github.com/foods-platform/foods-backend/internal/modules/attendance/domain"
	"github.com/jackc/pgx/v5"
)

// ListEmployees lee todas las fichas laborales de la empresa y la fecha local
// actual en un solo batch dentro de la transacción activa.
func (r *Repository) ListEmployees(ctx context.Context, s application.Scope) ([]domain.Employee, string, error) {
	b := &pgx.Batch{}
	b.Queue(`SELECT COALESCE((SELECT (now() AT TIME ZONE timezone)::date::text FROM locations WHERE organization_id=$1 AND id=$2::uuid AND active), (now() AT TIME ZONE 'UTC')::date::text)`, s.OrganizationID, s.LocationID)
	b.Queue(`SELECT id::text,COALESCE(user_id::text,''),data FROM attendance_employees WHERE organization_id=$1 ORDER BY data->>'name',id`, s.OrganizationID)
	br := r.db(ctx).SendBatch(ctx, b)
	defer br.Close()

	var today string
	if err := br.QueryRow().Scan(&today); err != nil {
		return nil, "", storage(err)
	}
	rows, err := br.Query()
	if err != nil {
		return nil, "", storage(err)
	}
	employees := []domain.Employee{}
	for rows.Next() {
		var id, userID string
		var data []byte
		if err = rows.Scan(&id, &userID, &data); err != nil {
			rows.Close()
			return nil, "", storage(err)
		}
		var e domain.Employee
		if err = json.Unmarshal(data, &e); err != nil {
			rows.Close()
			return nil, "", storage(err)
		}
		e.ID = id
		e.UserID = userID
		employees = append(employees, e)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, "", storage(err)
	}
	if err = br.Close(); err != nil {
		return nil, "", storage(err)
	}
	return employees, today, nil
}
