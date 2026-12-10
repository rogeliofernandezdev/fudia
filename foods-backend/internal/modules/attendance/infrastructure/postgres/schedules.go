package postgres

import (
	"context"
	"encoding/json"
	"github.com/foods-platform/foods-backend/internal/modules/attendance/application"
	"github.com/foods-platform/foods-backend/internal/modules/attendance/domain"
	"github.com/jackc/pgx/v5"
)

func (r *Repository) ScheduleBase(ctx context.Context, s application.Scope, f application.Filter, all bool) (application.ScheduleBase, error) {
	out := application.ScheduleBase{
		Employees:            []domain.Employee{},
		Policies:             []domain.PolicyVersion{},
		ScheduledEmployeeIDs: map[string]bool{},
	}
	b := &pgx.Batch{}
	b.Queue(`SELECT clock_timestamp(),l.id::text,l.name,l.timezone,p.country_code,l.latitude::float8,l.longitude::float8 FROM locations l JOIN organization_fiscal_profiles p ON p.id=l.fiscal_profile_id AND p.organization_id=l.organization_id WHERE l.organization_id=$1 AND l.id=$2 AND l.active`, s.OrganizationID, s.LocationID)
	b.Queue(`SELECT id::text,data FROM attendance_employees WHERE organization_id=$1 AND ($2 OR user_id=$3::uuid) ORDER BY data->>'name',id`, s.OrganizationID, all, s.UserID)
	b.Queue(`SELECT COALESCE(location_id::text,''),effective_from::text,data FROM attendance_policies WHERE organization_id=$1 ORDER BY effective_from`, s.OrganizationID)
	b.Queue(`SELECT DISTINCT j.employee_id::text FROM attendance_journeys j JOIN attendance_employees e ON e.id=j.employee_id AND e.organization_id=j.organization_id WHERE j.organization_id=$1 AND j.location_id=$2::uuid AND NOT j.cancelled AND j.work_date BETWEEN $3::date AND $4::date AND ($5 OR e.user_id=$6::uuid)`, s.OrganizationID, s.LocationID, f.From, f.To, all, s.UserID)
	br := r.db(ctx).SendBatch(ctx, b)
	defer br.Close()

	if err := br.QueryRow().Scan(&out.ObservedAt, &out.Location.ID, &out.Location.Name, &out.Location.Timezone, &out.Location.Country, &out.Location.Latitude, &out.Location.Longitude); err != nil {
		return out, storage(err)
	}

	rows, err := br.Query()
	if err != nil {
		return out, storage(err)
	}
	for rows.Next() {
		var e domain.Employee
		var data []byte
		if err = rows.Scan(&e.ID, &data); err != nil {
			rows.Close()
			return out, storage(err)
		}
		id := e.ID
		if err = json.Unmarshal(data, &e); err != nil {
			rows.Close()
			return out, storage(err)
		}
		e.ID = id
		out.Employees = append(out.Employees, e)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return out, storage(err)
	}

	rows, err = br.Query()
	if err != nil {
		return out, storage(err)
	}
	for rows.Next() {
		var p domain.PolicyVersion
		var data []byte
		if err = rows.Scan(&p.LocationID, &p.EffectiveFrom, &data); err == nil {
			err = json.Unmarshal(data, &p.Policy)
		}
		if err != nil {
			rows.Close()
			return out, storage(err)
		}
		out.Policies = append(out.Policies, p)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return out, storage(err)
	}

	rows, err = br.Query()
	if err != nil {
		return out, storage(err)
	}
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			rows.Close()
			return out, storage(err)
		}
		out.ScheduledEmployeeIDs[id] = true
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return out, storage(err)
	}

	if err = br.Close(); err != nil {
		return out, storage(err)
	}
	return out, nil
}

func (r *Repository) JourneysForEmployees(ctx context.Context, s application.Scope, f application.Filter, employeeIDs []string) ([]domain.Journey, error) {
	if len(employeeIDs) == 0 {
		return []domain.Journey{}, nil
	}
	rows, err := r.db(ctx).Query(ctx, `SELECT j.id::text,j.location_id::text,l.name,j.employee_id::text,COALESCE(e.user_id::text,''),e.data->>'name',j.work_date::text,j.cancelled,j.data FROM attendance_journeys j JOIN attendance_employees e ON e.id=j.employee_id AND e.organization_id=j.organization_id JOIN locations l ON l.id=j.location_id AND l.organization_id=j.organization_id WHERE j.organization_id=$1 AND j.location_id=$2::uuid AND NOT j.cancelled AND j.work_date BETWEEN $3::date AND $4::date AND j.employee_id = ANY($5::uuid[]) ORDER BY j.starts_at,j.id`, s.OrganizationID, s.LocationID, f.From, f.To, employeeIDs)
	if err != nil {
		return nil, storage(err)
	}
	defer rows.Close()
	out := []domain.Journey{}
	for rows.Next() {
		var j domain.Journey
		var data []byte
		if err = rows.Scan(&j.ID, &j.LocationID, &j.LocationName, &j.EmployeeID, &j.EmployeeUserID, &j.EmployeeName, &j.Date, &j.Cancelled, &data); err != nil {
			return nil, storage(err)
		}
		var saved domain.Journey
		if err = json.Unmarshal(data, &saved); err != nil {
			return nil, storage(err)
		}
		saved.ID = j.ID
		saved.LocationID = j.LocationID
		saved.LocationName = j.LocationName
		saved.EmployeeID = j.EmployeeID
		saved.EmployeeName = j.EmployeeName
		saved.EmployeeUserID = j.EmployeeUserID
		saved.Date = j.Date
		saved.Cancelled = j.Cancelled
		out = append(out, saved)
	}
	if err = rows.Err(); err != nil {
		return nil, storage(err)
	}
	return out, nil
}
