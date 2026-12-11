package postgres

import (
	"context"
	"time"

	"github.com/foods-platform/foods-backend/internal/modules/service/application"
)

// The same half-open interval is used by preview, writes and the database
// exclusion constraint. Tolerance never extends the reserved interval.
// A walk-in active table order (without a linked reservation) blocks for an
// estimated 2 hours from its creation time, releasing early if closed/cancelled;
// once those 2 hours have elapsed, bookings are allowed from now onwards even
// if the walk-in order remains open. Seated reservations block only their
// scheduled interval, even while their table account remains open.
const reservationTableConflictSQL = `EXISTS(
 SELECT 1 FROM reservations r WHERE r.organization_id=t.organization_id AND r.location_id=t.location_id
 AND r.table_id=t.id AND r.status IN ('pending','confirmed','seated')
 AND r.starts_at<$3::timestamptz+make_interval(mins=>$4)
 AND r.starts_at+make_interval(mins=>r.duration_minutes)>$3::timestamptz
 AND ($5='' OR r.id::text<>$5)
) OR EXISTS(
 SELECT 1 FROM orders o WHERE o.organization_id=t.organization_id AND o.location_id=t.location_id
 AND o.table_id=t.id AND o.status<>'cancelado'
 AND (o.status<>'entregado' OR ((o.channel='salon' OR (o.channel='whatsapp' AND o.table_id IS NOT NULL)) AND o.completed_at IS NULL))
 AND NOT EXISTS(SELECT 1 FROM reservations booked WHERE booked.organization_id=o.organization_id
 AND booked.location_id=o.location_id AND booked.order_id=o.id)
 AND $3::timestamptz<date_trunc('minute',o.created_at)+interval '2 hours'
 AND $3::timestamptz+make_interval(mins=>$4)>date_trunc('minute',o.created_at)
)`

func (r *Reservations) AvailableTables(ctx context.Context, s scope, start time.Time, duration, guests int, excludeID string) ([]application.ReservationTableAvailability, error) {
	items := []application.ReservationTableAvailability{}
	rows, err := r.db(ctx).Query(ctx, `SELECT t.id::text,t.name,t.seats,t.seats>=$6 AND NOT (`+reservationTableConflictSQL+`)
 FROM tables t WHERE t.organization_id=$1 AND t.location_id=$2 AND t.active AND t.service_type='table'
 ORDER BY t.name,t.id`, s.OrganizationID, s.LocationID, start, duration, excludeID, guests)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var item application.ReservationTableAvailability
		if err := rows.Scan(&item.ID, &item.Name, &item.Seats, &item.Available); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}
