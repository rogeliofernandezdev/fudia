package postgres

import (
	"context"
	"errors"
	"github.com/jackc/pgx/v5"
)

// ClaimTable runs under the table lock held by Orders. Reservations are locked
// in the same table -> reservation order as seating and schedule changes.
func (r *Reservations) ClaimTable(ctx context.Context, s scope, tableID, orderID string) (string, error) {
	var id, customer, status string
	err := r.db(ctx).QueryRow(ctx, `SELECT id::text,customer_name,status FROM reservations
 WHERE organization_id=$1 AND location_id=$2 AND table_id=$3
 AND (order_id IS NULL OR EXISTS(SELECT 1 FROM orders o WHERE o.id=reservations.order_id
   AND o.organization_id=$1 AND o.location_id=$2 AND o.status='cancelado'))
 AND (status='seated' OR (status IN ('pending','confirmed') AND starts_at<=now()
   AND starts_at+make_interval(mins=>duration_minutes)>now()
   AND starts_at+make_interval(mins=>tolerance_minutes)>now()))
 ORDER BY CASE WHEN status='seated' THEN 0 ELSE 1 END,starts_at,id LIMIT 1 FOR UPDATE`, s.OrganizationID, s.LocationID, tableID).Scan(&id, &customer, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	if status != "seated" {
		return customer, nil
	}
	_, err = r.db(ctx).Exec(ctx, `UPDATE reservations SET order_id=$4,updated_at=now()
 WHERE id=$1 AND organization_id=$2 AND location_id=$3`, id, s.OrganizationID, s.LocationID, orderID)
	return "", err
}

func (r *Reservations) CompleteTable(ctx context.Context, s scope, orderID string) (string, error) {
	var id string
	err := r.db(ctx).QueryRow(ctx, `UPDATE reservations r SET status='attended',order_id=o.id,updated_at=now()
 FROM orders o WHERE (r.order_id=o.id OR (r.order_id IS NULL AND EXISTS(SELECT 1 FROM payments p
   WHERE p.order_id=o.id AND p.reservation_id=r.id AND p.organization_id=r.organization_id
     AND p.location_id=r.location_id AND p.deposit_outcome='applied')))
 AND r.organization_id=o.organization_id AND r.location_id=o.location_id AND r.table_id=o.table_id
 AND r.organization_id=$1 AND r.location_id=$2 AND o.id=$3 AND r.status='seated'
 AND o.completed_at IS NOT NULL AND (NOT (o.channel='salon' OR (o.channel='whatsapp' AND o.table_id IS NOT NULL)) OR o.bill_closed_at IS NOT NULL) AND o.status='entregado' AND o.paid_amount>=o.total
 RETURNING r.id::text`, s.OrganizationID, s.LocationID, orderID).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	return id, err
}
