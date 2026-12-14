package postgres

import (
	"context"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
)

func (r *Orders) SetBenefitTotals(ctx context.Context, s scope, id, discount, courtesy string) error {
	tag, err := r.db(ctx).Exec(ctx, `UPDATE orders SET discount_total=$4,courtesy_total=$5,total=subtotal+delivery_fee-$4::numeric-$5::numeric,updated_at=now()
 WHERE id=$1 AND organization_id=$2 AND location_id=$3 AND completed_at IS NULL AND status<>'cancelado' AND $4::numeric>=0 AND $5::numeric>=0 AND subtotal>=$4::numeric+$5::numeric`, id, s.OrganizationID, s.LocationID, discount, courtesy)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return apperror.New(apperror.Conflict, "benefit_changed", "El pedido cambió o los beneficios superan el subtotal.")
	}
	return nil
}
func (r *Orders) MarkCourtesyClosed(ctx context.Context, s scope, id string) error {
	tag, err := r.db(ctx).Exec(ctx, `UPDATE orders SET courtesy_closed_at=now(),completed_at=now(),status='entregado',updated_at=now() WHERE id=$1 AND organization_id=$2 AND location_id=$3 AND total=0 AND completed_at IS NULL`, id, s.OrganizationID, s.LocationID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return apperror.New(apperror.Conflict, "benefit_changed", "No pudimos cerrar esta cortesía.")
	}
	return nil
}
