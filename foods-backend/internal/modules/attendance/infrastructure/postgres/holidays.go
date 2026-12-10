package postgres

import (
	"context"
	"fmt"
	"github.com/foods-platform/foods-backend/internal/modules/attendance/application"
	"github.com/jackc/pgx/v5"
)

func (r *Repository) ListHolidays(ctx context.Context, s application.Scope, year int) ([]application.Holiday, error) {
	out := []application.Holiday{}
	rows, err := r.db(ctx).Query(ctx, `SELECT h.holiday_date::text,h.name,h.source FROM attendance_holidays h JOIN locations l ON l.organization_id=h.organization_id AND l.id=$2 JOIN organization_fiscal_profiles p ON p.id=l.fiscal_profile_id AND p.country_code=h.country_code WHERE h.organization_id=$1 AND h.holiday_date >=$3::date AND h.holiday_date<$4::date ORDER BY h.holiday_date`, s.OrganizationID, s.LocationID, fmt.Sprintf("%04d-01-01", year), fmt.Sprintf("%04d-01-01", year+1))
	if err != nil {
		return out, storage(err)
	}
	defer rows.Close()
	for rows.Next() {
		var h application.Holiday
		if err = rows.Scan(&h.Date, &h.Name, &h.Source); err != nil {
			return out, storage(err)
		}
		out = append(out, h)
	}
	return out, storage(rows.Err())
}

func (r *Repository) ImportHolidays(ctx context.Context, s application.Scope, in application.HolidayImport) error {
	b := &pgx.Batch{}
	for _, h := range in.Items {
		b.Queue(`INSERT INTO attendance_holidays(organization_id,country_code,holiday_date,name,source) SELECT $1,p.country_code,$3::date,$4,$5 FROM locations l JOIN organization_fiscal_profiles p ON p.id=l.fiscal_profile_id AND p.organization_id=l.organization_id WHERE l.organization_id=$1 AND l.id=$2 ON CONFLICT(organization_id,country_code,holiday_date) DO UPDATE SET name=EXCLUDED.name, source=EXCLUDED.source`, s.OrganizationID, s.LocationID, h.Date, h.Name, in.Source)
	}
	return storage(r.db(ctx).SendBatch(ctx, b).Close())
}
