package postgres

import (
	"context"
	attendance "github.com/foods-platform/foods-backend/internal/modules/attendance/contracts"
	"github.com/foods-platform/foods-backend/internal/modules/billing/application"
	"github.com/foods-platform/foods-backend/internal/platform/database"
	"github.com/jackc/pgx/v5"
)

type Personnel struct{ base *Payments }

func NewPersonnel(p *Payments) *Personnel                     { return &Personnel{p} }
func (r *Personnel) db(ctx context.Context) database.Executor { return r.base.db(ctx) }
func (r *Personnel) PaymentsList(ctx context.Context, s scope) ([]attendance.Payment, error) {
	out := []attendance.Payment{}
	rows, err := r.db(ctx).Query(ctx, `SELECT p.id::text,p.payable_id::text,p.amount_minor,m.name,u.full_name,to_char(p.paid_at,'YYYY-MM-DD"T"HH24:MI:SSOF') FROM personnel_payments p JOIN payment_methods m ON m.organization_id=p.organization_id AND m.code=p.payment_method JOIN users u ON u.id=p.paid_by WHERE p.organization_id=$1 AND p.location_id=$2 AND (p.expense_id IS NULL OR EXISTS(SELECT 1 FROM expenses e WHERE e.id=p.expense_id AND e.status='active')) ORDER BY p.paid_at DESC`, s.OrganizationID, s.LocationID)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var p attendance.Payment
		if err = rows.Scan(&p.ID, &p.PayableID, &p.Amount, &p.Method, &p.Actor, &p.At); err != nil {
			return out, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// Payments satisfies PersonnelRepository without changing the existing payment adapter.
func (r *Personnel) Payments(ctx context.Context, s scope) ([]attendance.Payment, error) {
	return r.PaymentsList(ctx, s)
}
func (r *Personnel) Paid(ctx context.Context, s scope, id string) (int64, error) {
	var paid int64
	err := r.db(ctx).QueryRow(ctx, `SELECT COALESCE(sum(p.amount_minor),0)::bigint FROM personnel_payments p WHERE p.organization_id=$1 AND p.location_id=$2 AND p.payable_id=$3::uuid AND (p.expense_id IS NULL OR EXISTS(SELECT 1 FROM expenses e WHERE e.id=p.expense_id AND e.status='active'))`, s.OrganizationID, s.LocationID, id).Scan(&paid)
	return paid, err
}

const personnelRequestSelect = `SELECT p.id::text,p.payable_id::text,p.employee_name,p.amount_minor,p.payment_method,p.status,p.requested_by::text,COALESCE(u.full_name,''),p.reason,to_char(p.created_at,'YYYY-MM-DD"T"HH24:MI:SSOF') FROM personnel_payment_requests p LEFT JOIN users u ON u.id=p.decided_by WHERE p.organization_id=$1 AND p.location_id=$2 `

func scanPersonnelRequest(row pgx.Row) (application.PersonnelRequest, error) {
	var p application.PersonnelRequest
	err := row.Scan(&p.ID, &p.PayableID, &p.EmployeeName, &p.Amount, &p.Method, &p.Status, &p.RequestedBy, &p.DecidedBy, &p.Reason, &p.At)
	return p, err
}
func (r *Personnel) Requests(ctx context.Context, s scope) ([]application.PersonnelRequest, error) {
	out := []application.PersonnelRequest{}
	rows, err := r.db(ctx).Query(ctx, personnelRequestSelect+`ORDER BY p.created_at DESC`, s.OrganizationID, s.LocationID)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		p, err := scanPersonnelRequest(rows)
		if err != nil {
			return out, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}
func (r *Personnel) LockRequest(ctx context.Context, s scope, id string) (application.PersonnelRequest, error) {
	p, err := scanPersonnelRequest(r.db(ctx).QueryRow(ctx, personnelRequestSelect+`AND p.id=$3::uuid FOR UPDATE OF p`, s.OrganizationID, s.LocationID, database.UUIDArg(id)))
	return p, billingError(err)
}
func (r *Personnel) Request(ctx context.Context, s scope, in application.PersonnelInput) (application.PersonnelRequest, error) {
	var id string
	err := r.db(ctx).QueryRow(ctx, `INSERT INTO personnel_payment_requests(organization_id,location_id,payable_id,amount_minor,payment_method,status,requested_by,employee_name) VALUES($1,$2,$3,$4,$5,'requested',$6,$7) RETURNING id::text`, s.OrganizationID, s.LocationID, in.PayableID, in.Amount, in.PaymentMethod, s.UserID, in.EmployeeName).Scan(&id)
	if err != nil {
		return application.PersonnelRequest{}, err
	}
	return r.LockRequest(ctx, s, id)
}
func (r *Personnel) Decide(ctx context.Context, s scope, id, decision, reason string) error {
	_, err := r.db(ctx).Exec(ctx, `UPDATE personnel_payment_requests SET status=$4,decided_by=$5,decided_at=now(),reason=$6 WHERE organization_id=$1 AND location_id=$2 AND id=$3::uuid`, s.OrganizationID, s.LocationID, id, decision, s.UserID, reason)
	return err
}
func (r *Personnel) Record(ctx context.Context, s scope, shift string, in application.PersonnelInput, expense, movement string, cash bool) error {
	_, err := r.db(ctx).Exec(ctx, `INSERT INTO personnel_payments(organization_id,location_id,payable_id,request_id,cash_shift_id,expense_id,movement_id,amount_minor,payment_method,affects_cash,paid_by,employee_name,concept) VALUES($1,$2,$3,NULLIF($4,'')::uuid,$5,NULLIF($6,'')::uuid,NULLIF($7,'')::uuid,$8,$9,$10,$11,$12,$13)`, s.OrganizationID, s.LocationID, in.PayableID, in.RequestID, shift, expense, movement, in.Amount, in.PaymentMethod, cash, s.UserID, in.EmployeeName, in.Concept)
	if err != nil {
		return err
	}
	if in.RequestID != "" {
		_, err = r.db(ctx).Exec(ctx, `UPDATE personnel_payment_requests SET status='paid' WHERE organization_id=$1 AND location_id=$2 AND id=$3::uuid AND status='approved'`, s.OrganizationID, s.LocationID, in.RequestID)
	}
	return err
}
func (r *Personnel) PersonnelCategory(ctx context.Context, s scope) (string, error) {
	var id string
	err := r.db(ctx).QueryRow(ctx, `INSERT INTO expense_categories(organization_id,name) VALUES($1,'Pago de personal') ON CONFLICT(organization_id,lower(name)) DO UPDATE SET active=true RETURNING id::text`, s.OrganizationID).Scan(&id)
	return id, err
}
