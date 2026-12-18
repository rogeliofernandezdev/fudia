package postgres

import (
	"context"
	"errors"
	"github.com/foods-platform/foods-backend/internal/modules/service/application"
	"github.com/foods-platform/foods-backend/internal/modules/service/contracts"
	"github.com/jackc/pgx/v5"
	"time"
)

func (r *Reservations) OnlineOptions(ctx context.Context, s scope) (contracts.ReservationOptions, error) {
	var out contracts.ReservationOptions
	err := r.db(ctx).QueryRow(ctx, `SELECT o.trade_name,l.name,l.address,l.phone,l.timezone,to_char(now() AT TIME ZONE l.timezone,'YYYY-MM-DD'),
	 p.country_code::text,p.currency_symbol,p.currency_decimals,p.currency_position,l.reservation_deposit_amount::text,l.reservation_tolerance_minutes,l.reservation_auto_confirm
	 FROM locations l JOIN organization_fiscal_profiles p ON p.id=l.fiscal_profile_id AND p.organization_id=l.organization_id AND p.active
	 JOIN organizations o ON o.id=l.organization_id AND o.active
	 WHERE l.id=$1 AND l.organization_id=$2 AND l.active`, s.LocationID, s.OrganizationID).Scan(
		&out.OrganizationName, &out.LocationName, &out.LocationAddress, &out.LocationPhone, &out.Timezone, &out.CurrentDate, &out.Country, &out.CurrencySymbol, &out.CurrencyDecimals, &out.CurrencyPosition, &out.DepositAmount, &out.ToleranceMinutes, &out.AutoConfirm)
	return out, serviceError(err)
}

// Lock the candidate set once, in the same table -> reservation order used by
// manual scheduling. A fresh statement after any wait sees committed reservations.
// Online availability is based on time/occupancy, never configured chair counts.
func (r *Reservations) LockOnlineTables(ctx context.Context, s scope) error {
	_, err := r.db(ctx).Exec(ctx, `SELECT id FROM tables WHERE organization_id=$1 AND location_id=$2
	 AND active AND service_type='table' ORDER BY id FOR UPDATE`, s.OrganizationID, s.LocationID)
	return err
}

func (r *Reservations) AvailableOnlineTable(ctx context.Context, s scope, starts time.Time, duration, guests int) (application.OnlineReservationTable, error) {
	var out application.OnlineReservationTable
	err := r.db(ctx).QueryRow(ctx, `SELECT t.id::text,t.name,t.zone FROM tables t
	 WHERE t.organization_id=$1 AND t.location_id=$2 AND t.active AND t.service_type='table'
	 AND NOT (`+reservationTableConflictSQL+`)
	 AND NOT EXISTS(SELECT 1 FROM reservations r WHERE r.organization_id=t.organization_id AND r.location_id=t.location_id
	   AND r.table_id IS NULL AND r.status IN ('pending','confirmed','seated')
	   AND r.starts_at<$3::timestamptz+make_interval(mins=>$4)
	   AND r.starts_at+make_interval(mins=>r.duration_minutes)>$3::timestamptz)
	 ORDER BY EXISTS(SELECT 1 FROM orders o WHERE o.organization_id=t.organization_id AND o.location_id=t.location_id
	   AND o.table_id=t.id AND o.status<>'cancelado'
	   AND (o.status<>'entregado' OR ((o.channel='salon' OR (o.channel='whatsapp' AND o.table_id IS NOT NULL)) AND o.completed_at IS NULL))),
	   CASE WHEN t.seats>=$6 THEN 0 ELSE 1 END,
	   CASE WHEN t.seats>=$6 THEN t.seats ELSE -t.seats END,
	   t.id LIMIT 1`, s.OrganizationID, s.LocationID, starts, duration, "", guests).Scan(&out.ID, &out.Name, &out.Zone)
	if errors.Is(err, pgx.ErrNoRows) {
		return out, nil
	}
	return out, err
}
