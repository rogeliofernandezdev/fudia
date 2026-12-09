package postgres

import (
	"context"
	"github.com/foods-platform/foods-backend/internal/modules/attendance/contracts"
	"github.com/foods-platform/foods-backend/internal/platform/database"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/jackc/pgx/v5"
)

const payableSelect = `SELECT p.id::text,p.employee_id::text,e.data->>'name',p.kind,p.period_from::text,p.period_to::text,p.amount_minor,p.needs_review,
 COALESCE((SELECT (data->>'paymentApproval')::boolean FROM attendance_policies WHERE organization_id=p.organization_id AND location_id=p.location_id AND effective_from<=(now() AT TIME ZONE l.timezone)::date ORDER BY effective_from DESC LIMIT 1),
 (SELECT (data->>'paymentApproval')::boolean FROM attendance_policies WHERE organization_id=p.organization_id AND location_id IS NULL AND effective_from<=(now() AT TIME ZONE l.timezone)::date ORDER BY effective_from DESC LIMIT 1))
 FROM attendance_payables p JOIN attendance_employees e ON e.id=p.employee_id AND e.organization_id=p.organization_id JOIN locations l ON l.id=p.location_id AND l.organization_id=p.organization_id
 WHERE p.organization_id=$1 AND p.location_id=$2 `

func scanPayable(row pgx.Row) (contracts.Payable, error) {
	var p contracts.Payable
	err := row.Scan(&p.ID, &p.EmployeeID, &p.EmployeeName, &p.Kind, &p.From, &p.To, &p.Amount, &p.NeedsReview, &p.RequireApproval)
	return p, err
}
func (r *Repository) Payables(ctx context.Context, s requestscope.Scope) ([]contracts.Payable, error) {
	out := []contracts.Payable{}
	rows, err := r.db(ctx).Query(ctx, payableSelect+`ORDER BY p.period_from DESC,p.id`, s.OrganizationID, s.LocationID)
	if err != nil {
		return out, storage(err)
	}
	defer rows.Close()
	for rows.Next() {
		p, err := scanPayable(rows)
		if err != nil {
			return out, storage(err)
		}
		out = append(out, p)
	}
	return out, storage(rows.Err())
}
func (r *Repository) LockPayable(ctx context.Context, s requestscope.Scope, id string) (contracts.Payable, error) {
	p, err := scanPayable(r.db(ctx).QueryRow(ctx, payableSelect+`AND p.id=$3::uuid FOR UPDATE OF p`, s.OrganizationID, s.LocationID, database.UUIDArg(id)))
	return p, storage(err)
}
