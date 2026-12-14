package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/foods-platform/foods-backend/internal/modules/attendance/application"
	"github.com/foods-platform/foods-backend/internal/modules/attendance/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/database"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"reflect"
	"time"
)

type Repository struct{ pool *pgxpool.Pool }

func New(pool *pgxpool.Pool) *Repository { return &Repository{pool} }
func (r *Repository) db(ctx context.Context) database.Executor {
	return database.ExecutorFor(ctx, r.pool)
}
func encode(v any) []byte { data, _ := json.Marshal(v); return data }
func storage(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return application.NotFound()
	}
	var p *pgconn.PgError
	if errors.As(err, &p) && (p.Code == "23505" || p.Code == "23P01") {
		return apperror.New(apperror.Conflict, "attendance_duplicate", "Ya existe el registro, la vigencia o una obligación que se superpone.")
	}
	return application.StorageError(err)
}
func (r *Repository) Snapshot(ctx context.Context, s application.Scope, f application.Filter, all bool) (application.Snapshot, error) {
	out := application.Snapshot{Employees: []domain.Employee{}, Journeys: []domain.Journey{}, Policies: []domain.PolicyVersion{}, Holidays: []application.Holiday{}, Users: []domain.Option{}, Locations: []domain.Option{}}
	includeDirectory := f.View == "" || f.View == "full"
	empArg := database.UUIDArg(f.EmployeeID)
	b := &pgx.Batch{}
	b.Queue(`SELECT clock_timestamp(),l.id::text,l.name,l.timezone,p.country_code,l.latitude::float8,l.longitude::float8 FROM locations l JOIN organization_fiscal_profiles p ON p.id=l.fiscal_profile_id AND p.organization_id=l.organization_id WHERE l.organization_id=$1 AND l.id=$2 AND l.active`, s.OrganizationID, s.LocationID)
	b.Queue(`SELECT id::text,data FROM attendance_employees WHERE organization_id=$1 AND ($2 OR user_id=$3::uuid) AND ($4::uuid IS NULL OR id=$4::uuid) ORDER BY data->>'name',id`, s.OrganizationID, all, s.UserID, empArg)
	b.Queue(`SELECT j.id::text,j.location_id::text,l.name,j.employee_id::text,COALESCE(e.user_id::text,''),e.data->>'name',j.work_date::text,j.cancelled,j.data FROM attendance_journeys j JOIN attendance_employees e ON e.id=j.employee_id AND e.organization_id=j.organization_id JOIN locations l ON l.id=j.location_id AND l.organization_id=j.organization_id WHERE j.organization_id=$1 AND j.work_date BETWEEN $2::date AND $3::date AND ($4 OR (e.user_id=$5::uuid AND j.location_id=$6::uuid)) AND ($7::uuid IS NULL OR j.employee_id=$7::uuid) ORDER BY j.starts_at,j.id`, s.OrganizationID, f.From, f.To, all, s.UserID, s.LocationID, empArg)
	b.Queue(`SELECT COALESCE(location_id::text,''),effective_from::text,data FROM attendance_policies WHERE organization_id=$1 ORDER BY effective_from`, s.OrganizationID)
	b.Queue(`SELECT holiday_date::text,name,source FROM attendance_holidays WHERE organization_id=$2 AND country_code=(SELECT p.country_code FROM locations l JOIN organization_fiscal_profiles p ON p.id=l.fiscal_profile_id WHERE l.id=$1::uuid AND l.organization_id=$2) AND holiday_date BETWEEN $3::date AND $4::date ORDER BY holiday_date`, s.LocationID, s.OrganizationID, f.From, f.To)
	if includeDirectory {
		b.Queue(`SELECT id::text,full_name FROM users WHERE organization_id=$1 AND active AND NOT platform_admin AND $2 ORDER BY full_name`, s.OrganizationID, all)
		b.Queue(`SELECT id::text,name FROM locations WHERE organization_id=$1 AND active AND $2 ORDER BY name`, s.OrganizationID, all)
	}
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
		var j domain.Journey
		var data []byte
		if err = rows.Scan(&j.ID, &j.LocationID, &j.LocationName, &j.EmployeeID, &j.EmployeeUserID, &j.EmployeeName, &j.Date, &j.Cancelled, &data); err != nil {
			rows.Close()
			return out, storage(err)
		}
		var saved domain.Journey
		if err = json.Unmarshal(data, &saved); err != nil {
			rows.Close()
			return out, storage(err)
		}
		saved.ID = j.ID
		saved.LocationID = j.LocationID
		saved.LocationName = j.LocationName
		saved.EmployeeID = j.EmployeeID
		saved.EmployeeName = j.EmployeeName
		saved.EmployeeUserID = j.EmployeeUserID
		saved.Date = j.Date
		saved.Cancelled = j.Cancelled
		out.Journeys = append(out.Journeys, saved)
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
		var h application.Holiday
		if err = rows.Scan(&h.Date, &h.Name, &h.Source); err != nil {
			rows.Close()
			return out, storage(err)
		}
		out.Holidays = append(out.Holidays, h)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return out, storage(err)
	}
	if includeDirectory {
		for _, target := range []*[]domain.Option{&out.Users, &out.Locations} {
			rows, err = br.Query()
			if err != nil {
				return out, storage(err)
			}
			for rows.Next() {
				var o domain.Option
				if err = rows.Scan(&o.Value, &o.Label); err != nil {
					rows.Close()
					return out, storage(err)
				}
				*target = append(*target, o)
			}
			err = rows.Err()
			rows.Close()
			if err != nil {
				return out, storage(err)
			}
		}
	}
	if err = br.Close(); err != nil {
		return out, storage(err)
	}
	// Resolve effective versions by work date, preserving historical data when
	// later versions are added. A local override never leaks into another local.
	for i := range out.Journeys {
		j := &out.Journeys[i]
		for _, e := range out.Employees {
			if e.ID == j.EmployeeID {
				if t, ok := e.At(j.Date); ok {
					j.Terms = t
				}
				break
			}
		}
		{
			j.Policy = application.PolicyAt(out.Policies, j.LocationID, j.Date)
			for _, h := range out.Holidays {
				if h.Date == j.Date {
					j.Holiday = h.Name
				}
			}
		}
	}
	return out, nil
}
func (r *Repository) LockEmployee(ctx context.Context, s application.Scope, id string) error {
	var found string
	err := r.db(ctx).QueryRow(ctx, `SELECT id::text FROM attendance_employees WHERE organization_id=$1 AND id=$2::uuid FOR UPDATE`, s.OrganizationID, database.UUIDArg(id)).Scan(&found)
	return storage(err)
}
func (r *Repository) SaveEmployee(ctx context.Context, s application.Scope, id string, in domain.Employee) (string, error) {
	var allowed bool
	err := r.db(ctx).QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM locations WHERE organization_id=$1 AND id=$2::uuid AND active) AND ($3='' OR EXISTS(SELECT 1 FROM users WHERE organization_id=$1 AND id=NULLIF($3,'')::uuid AND active AND NOT platform_admin))`, s.OrganizationID, in.Terms[0].LocationID, in.UserID).Scan(&allowed)
	if err != nil {
		return "", storage(err)
	}
	if !allowed {
		return "", application.NotFound()
	}
	if id != "" {
		var data []byte
		var today string
		err = r.db(ctx).QueryRow(ctx, `SELECT data,(now() AT TIME ZONE (SELECT timezone FROM locations WHERE id=$3::uuid))::date::text FROM attendance_employees WHERE organization_id=$1 AND id=$2::uuid FOR UPDATE`, s.OrganizationID, database.UUIDArg(id), s.LocationID).Scan(&data, &today)
		if err != nil {
			return "", storage(err)
		}
		var old domain.Employee
		if err = json.Unmarshal(data, &old); err != nil {
			return "", storage(err)
		}
		in.BasicActive = old.BasicActive
		if len(old.Terms) > 0 {
			next := in.Terms[0]
			latest := old.Terms[len(old.Terms)-1]
			comparison := next
			comparison.EffectiveFrom = latest.EffectiveFrom
			if reflect.DeepEqual(comparison, latest) {
				in.Terms = old.Terms
			} else {
				if next.EffectiveFrom < today || next.EffectiveFrom < latest.EffectiveFrom {
					return "", apperror.New(apperror.Conflict, "attendance_terms_history", "Agrega una vigencia actual o futura para conservar las condiciones anteriores.")
				}
				if next.EffectiveFrom == latest.EffectiveFrom {
					var accrued bool
					err = r.db(ctx).QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM attendance_journeys WHERE organization_id=$1 AND employee_id=$2::uuid AND work_date>=$3::date AND starts_at<=clock_timestamp()) OR EXISTS(SELECT 1 FROM attendance_payables WHERE organization_id=$1 AND employee_id=$2::uuid AND period_to>=$3::date)`, s.OrganizationID, id, next.EffectiveFrom).Scan(&accrued)
					if err != nil {
						return "", storage(err)
					}
					if accrued {
						return "", apperror.New(apperror.Conflict, "attendance_terms_history", "Esa vigencia ya tiene jornadas devengadas. Elige una fecha posterior.")
					}
					in.Terms = append(old.Terms[:len(old.Terms)-1], next)
				} else {
					in.Terms = append(old.Terms, next)
				}
			}
		}
		_, err = r.db(ctx).Exec(ctx, `UPDATE attendance_employees SET document=$3,user_id=NULLIF($4,'')::uuid,data=$5,updated_at=now() WHERE organization_id=$1 AND id=$2::uuid`, s.OrganizationID, id, in.Document, in.UserID, encode(in))
	} else {
		err = r.db(ctx).QueryRow(ctx, `INSERT INTO attendance_employees(organization_id,document,user_id,data) VALUES($1,$2,NULLIF($3,'')::uuid,$4) RETURNING id::text`, s.OrganizationID, in.Document, in.UserID, encode(in)).Scan(&id)
	}
	if err != nil {
		return "", storage(err)
	}
	return id, nil
}
func (r *Repository) SavePolicy(ctx context.Context, s application.Scope, in domain.PolicyVersion) error {
	// Append-only versions cannot rewrite conditions already applied to a day.
	tag, err := r.db(ctx).Exec(ctx, `INSERT INTO attendance_policies(organization_id,location_id,effective_from,data,created_by) SELECT $1,NULLIF($2,'')::uuid,$3::date,$4,$5 WHERE $3::date >= (now() AT TIME ZONE (SELECT timezone FROM locations WHERE id=$6::uuid))::date AND ($2<>'' OR EXISTS(SELECT 1 FROM user_roles ur JOIN roles ro ON ro.id=ur.role_id WHERE ur.user_id=$5::uuid AND ro.organization_id=$1 AND ro.active AND ro.system_key='administrator'))`, s.OrganizationID, in.LocationID, in.EffectiveFrom, encode(in.Policy), s.UserID, s.LocationID)
	if err != nil {
		return storage(err)
	}
	if tag.RowsAffected() == 0 {
		return apperror.New(apperror.Forbidden, "attendance_policy_scope", "La política de empresa requiere administrador y una vigencia actual o futura.")
	}
	return nil
}
func (r *Repository) SaveSchedule(ctx context.Context, s application.Scope, in domain.Schedule, journeys []domain.Journey) error {
	if in.ID != "" {
		var employee string
		err := r.db(ctx).QueryRow(ctx, `SELECT employee_id::text FROM attendance_schedules WHERE id=$1::uuid AND organization_id=$2 AND location_id=$3 FOR UPDATE`, database.UUIDArg(in.ID), s.OrganizationID, s.LocationID).Scan(&employee)
		if err != nil {
			return storage(err)
		}
		if employee != in.EmployeeID {
			return application.NotFound()
		}
		_, err = r.db(ctx).Exec(ctx, `UPDATE attendance_journeys SET cancelled=true,updated_at=now() WHERE organization_id=$1 AND location_id=$2 AND schedule_id=$3::uuid AND work_date >= $4::date AND starts_at>clock_timestamp() AND data->'marks'='[]'::jsonb AND data->'revisions'='[]'::jsonb`, s.OrganizationID, s.LocationID, in.ID, in.From)
		if err != nil {
			return storage(err)
		}
	}
	var id string
	err := r.db(ctx).QueryRow(ctx, `INSERT INTO attendance_schedules(organization_id,location_id,employee_id,starts_on,ends_on,data,created_by) VALUES($1,$2,$3,$4::date,$5::date,$6,$7) RETURNING id::text`, s.OrganizationID, s.LocationID, in.EmployeeID, in.From, in.To, encode(in), s.UserID).Scan(&id)
	if err != nil {
		return storage(err)
	}
	b := &pgx.Batch{}
	for _, j := range journeys {
		j.ScheduleID = id
		b.Queue(`INSERT INTO attendance_journeys(organization_id,location_id,employee_id,schedule_id,work_date,starts_at,ends_at,kind,data,created_by) VALUES($1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10)`, s.OrganizationID, s.LocationID, j.EmployeeID, id, j.Date, j.Segments[0].Start, j.Segments[len(j.Segments)-1].End, j.Kind, encode(j), s.UserID)
	}
	br := r.db(ctx).SendBatch(ctx, b)
	return storage(br.Close())
}
func (r *Repository) SaveJourney(ctx context.Context, s application.Scope, j domain.Journey) (string, error) {
	var id string
	err := r.db(ctx).QueryRow(ctx, `INSERT INTO attendance_journeys(organization_id,location_id,employee_id,work_date,starts_at,ends_at,kind,data,created_by) VALUES($1,$2,$3,$4::date,$5,$6,$7,$8,$9) RETURNING id::text`, s.OrganizationID, s.LocationID, j.EmployeeID, j.Date, j.Segments[0].Start, j.Segments[len(j.Segments)-1].End, j.Kind, encode(j), s.UserID).Scan(&id)
	return id, storage(err)
}
func (r *Repository) LockJourney(ctx context.Context, s application.Scope, id string) (domain.Journey, application.Location, time.Time, error) {
	var out domain.Journey
	var local application.Location
	var now time.Time
	// Employee before journey is also the lock order used by scheduling/settlement.
	var employeeID string
	err := r.db(ctx).QueryRow(ctx, `SELECT employee_id::text FROM attendance_journeys WHERE organization_id=$1 AND location_id=$2 AND id=$3::uuid`, s.OrganizationID, s.LocationID, database.UUIDArg(id)).Scan(&employeeID)
	if err != nil {
		return out, local, now, storage(err)
	}
	if err = r.LockEmployee(ctx, s, employeeID); err != nil {
		return out, local, now, err
	}
	var data, employee []byte
	err = r.db(ctx).QueryRow(ctx, `SELECT j.data,e.data,COALESCE(e.user_id::text,''),j.cancelled,l.latitude::float8,l.longitude::float8,l.timezone,l.name,clock_timestamp() FROM attendance_journeys j JOIN attendance_employees e ON e.id=j.employee_id AND e.organization_id=j.organization_id JOIN locations l ON l.id=j.location_id AND l.organization_id=j.organization_id WHERE j.organization_id=$1 AND j.location_id=$2 AND j.id=$3::uuid FOR UPDATE OF j`, s.OrganizationID, s.LocationID, database.UUIDArg(id)).Scan(&data, &employee, &out.EmployeeUserID, &out.Cancelled, &local.Latitude, &local.Longitude, &local.Timezone, &local.Name, &now)
	if err != nil {
		return out, local, now, storage(err)
	}
	user, cancelled := out.EmployeeUserID, out.Cancelled
	if err = json.Unmarshal(data, &out); err != nil {
		return out, local, now, storage(err)
	}
	out.ID = id
	out.EmployeeID = employeeID
	out.LocationID = s.LocationID
	out.LocationName = local.Name
	out.EmployeeUserID = user
	out.Cancelled = cancelled
	var e domain.Employee
	if err = json.Unmarshal(employee, &e); err != nil {
		return out, local, now, storage(err)
	}
	out.EmployeeName = e.Name
	if terms, ok := e.At(out.Date); ok {
		out.Terms = terms
	}
	// Resolve the policy in one query, including company inheritance.
	rows, err := r.db(ctx).Query(ctx, `SELECT COALESCE(location_id::text,''),effective_from::text,data FROM attendance_policies WHERE organization_id=$1 AND (location_id IS NULL OR location_id=$2) AND effective_from<=$3::date ORDER BY effective_from`, s.OrganizationID, s.LocationID, out.Date)
	if err != nil {
		return out, local, now, storage(err)
	}
	versions := []domain.PolicyVersion{}
	for rows.Next() {
		var v domain.PolicyVersion
		var data []byte
		if err = rows.Scan(&v.LocationID, &v.EffectiveFrom, &data); err == nil {
			err = json.Unmarshal(data, &v.Policy)
		}
		if err != nil {
			rows.Close()
			return out, local, now, storage(err)
		}
		versions = append(versions, v)
	}
	err = rows.Err()
	rows.Close()
	out.Policy = application.PolicyAt(versions, s.LocationID, out.Date)
	return out, local, now, storage(err)
}
func (r *Repository) UpdateJourney(ctx context.Context, s application.Scope, j domain.Journey) error {
	_, err := r.db(ctx).Exec(ctx, `UPDATE attendance_journeys SET data=$4,cancelled=$5,updated_at=now() WHERE organization_id=$1 AND location_id=$2 AND id=$3::uuid`, s.OrganizationID, s.LocationID, j.ID, encode(j), j.Cancelled)
	return storage(err)
}
func (r *Repository) HasPayable(ctx context.Context, s application.Scope, j domain.Journey) (bool, error) {
	var found bool
	err := r.db(ctx).QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM attendance_payables WHERE organization_id=$1 AND employee_id=$2::uuid AND (journey_id=$3::uuid OR (kind='habitual' AND $4::date BETWEEN period_from AND period_to)))`, s.OrganizationID, j.EmployeeID, j.ID, j.Date).Scan(&found)
	return found, storage(err)
}
func (r *Repository) InvalidatePayables(ctx context.Context, s application.Scope, j domain.Journey) error {
	_, err := r.db(ctx).Exec(ctx, `UPDATE attendance_payables SET needs_review=true WHERE organization_id=$1 AND employee_id=$2::uuid AND (journey_id=$3::uuid OR ($5='ordinary' AND kind='habitual' AND $4::date BETWEEN period_from AND period_to))`, s.OrganizationID, j.EmployeeID, j.ID, j.Date, j.Kind)
	return storage(err)
}
func (r *Repository) SavePayable(ctx context.Context, s application.Scope, employee, journey, from, to string, amount int64, estimate domain.Estimate) error {
	var overlap bool
	err := r.db(ctx).QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM attendance_payables WHERE organization_id=$1 AND employee_id=$2::uuid AND location_id=$3 AND (($4='' AND kind='habitual' AND period_from<=$6::date AND period_to>=$5::date) OR journey_id=NULLIF($4,'')::uuid))`, s.OrganizationID, employee, s.LocationID, journey, from, to).Scan(&overlap)
	if err != nil {
		return storage(err)
	}
	if overlap {
		tag, err := r.db(ctx).Exec(ctx, `UPDATE attendance_payables SET amount_minor=$7,data=$8,needs_review=false,validated_by=$9,validated_at=now() WHERE organization_id=$1 AND employee_id=$2::uuid AND location_id=$3 AND period_from=$5::date AND period_to=$6::date AND needs_review AND (($4='' AND kind='habitual') OR journey_id=NULLIF($4,'')::uuid)`, s.OrganizationID, employee, s.LocationID, journey, from, to, amount, encode(estimate), s.UserID)
		if err != nil {
			return storage(err)
		}
		if tag.RowsAffected() > 0 {
			return nil
		}
		return apperror.New(apperror.Conflict, "attendance_payable_exists", "Ya existe una obligación para ese período o jornal.")
	}
	kind := "habitual"
	if journey != "" {
		kind = "eventual"
	}
	_, err = r.db(ctx).Exec(ctx, `INSERT INTO attendance_payables(organization_id,location_id,employee_id,journey_id,kind,period_from,period_to,amount_minor,data,validated_by) VALUES($1,$2,$3,NULLIF($4,'')::uuid,$5,$6::date,$7::date,$8,$9,$10)`, s.OrganizationID, s.LocationID, employee, journey, kind, from, to, amount, encode(estimate), s.UserID)
	return storage(err)
}
