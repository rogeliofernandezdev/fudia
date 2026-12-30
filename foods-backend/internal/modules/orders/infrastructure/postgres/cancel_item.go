package postgres

import (
	"context"

	"github.com/foods-platform/foods-backend/internal/modules/orders/application"
	"github.com/foods-platform/foods-backend/internal/platform/database"
	"github.com/jackc/pgx/v5"
)

// LockCancelItemState bloquea el pedido y lee en un solo lote el estado de la
// línea, sus preparaciones, cobros, beneficios y despacho.
func (r *Orders) LockCancelItemState(ctx context.Context, s scope, orderID, itemID string) (application.CancelItemState, error) {
	oid := database.UUIDArg(orderID)
	iid := database.UUIDArg(itemID)
	batch := &pgx.Batch{}
	batch.Queue(`SELECT `+orderColumns+` FROM orders WHERE id=$1::uuid AND organization_id=$2::uuid AND location_id=$3::uuid FOR UPDATE`, oid, s.OrganizationID, s.LocationID)
	batch.Queue(`
		SELECT COALESCE(name,''), COALESCE(qty::float8,0), COALESCE(unit_price::float8,0)
		FROM order_items
		WHERE id=$1::uuid AND order_id=$2::uuid AND organization_id=$3::uuid
	`, iid, oid, s.OrganizationID)
	batch.Queue(`SELECT count(*)::int FROM order_items WHERE order_id=$1::uuid AND organization_id=$2::uuid`, oid, s.OrganizationID)
	batch.Queue(`
		SELECT COALESCE(bool_or(status='entregado' OR (destination<>'direct' AND status IN ('preparando','listo'))), false)
		FROM order_service_items
		WHERE order_item_id=$1::uuid AND order_id=$2::uuid AND organization_id=$3::uuid
	`, iid, oid, s.OrganizationID)
	batch.Queue(`
		SELECT EXISTS(
			SELECT 1 FROM payment_items
			WHERE order_item_id=$1::uuid AND order_id=$2::uuid AND organization_id=$3::uuid
		)
	`, iid, oid, s.OrganizationID)
	batch.Queue(`
		SELECT EXISTS(
			SELECT 1 FROM order_benefits
			WHERE order_id=$1::uuid AND organization_id=$2::uuid AND voided_at IS NULL
		) OR EXISTS(
			SELECT 1 FROM order_benefit_items
			WHERE order_item_id=$3::uuid AND order_id=$1::uuid AND organization_id=$2::uuid
		)
	`, oid, s.OrganizationID, iid)
	batch.Queue(`SELECT `+netPaidSQL+`::float8 FROM orders o WHERE o.id=$1::uuid AND o.organization_id=$2::uuid AND o.location_id=$3::uuid`, oid, s.OrganizationID, s.LocationID)
	batch.Queue(`
		SELECT EXISTS(
			SELECT 1 FROM delivery_dispatches d
			WHERE d.order_id=$1::uuid AND d.organization_id=$2::uuid AND d.location_id=$3::uuid
			  AND d.status IN ('accepted','picked_up','delivered')
		)
	`, oid, s.OrganizationID, s.LocationID)

	results := r.db(ctx).SendBatch(ctx, batch)
	var state application.CancelItemState
	var err error
	state.Order, err = scanOrder(results.QueryRow())
	if err == nil {
		itemErr := results.QueryRow().Scan(&state.ItemName, &state.ItemQty, &state.ItemUnitPrice)
		if itemErr == pgx.ErrNoRows {
			state.ItemFound = false
		} else if itemErr != nil {
			err = itemErr
		} else {
			state.ItemFound = true
		}
	}
	if err == nil {
		err = results.QueryRow().Scan(&state.ItemCount)
	}
	if err == nil {
		err = results.QueryRow().Scan(&state.ItemStarted)
	}
	if err == nil {
		err = results.QueryRow().Scan(&state.ItemHasPayments)
	}
	if err == nil {
		err = results.QueryRow().Scan(&state.OrderHasBenefits)
	}
	if err == nil {
		err = results.QueryRow().Scan(&state.NetPaid)
	}
	if err == nil {
		err = results.QueryRow().Scan(&state.PartnerAssigned)
	}
	return state, orderError(closeBatch(results, err))
}

// RecipeProductUsage devuelve las cantidades por producto del pedido que pueden
// consumir insumos por receta (plato simple y componentes de combos), igual que
// domain.PreparedRecipeProductUsage.
func (r *Orders) RecipeProductUsage(ctx context.Context, s scope, orderID string) (map[string]float64, error) {
	usage := map[string]float64{}
	rows, err := r.db(ctx).Query(ctx, `
		SELECT product_id::text, qty::float8
		FROM order_items
		WHERE order_id=$1::uuid AND organization_id=$2::uuid AND product_id IS NOT NULL
		UNION ALL
		SELECT s.option_product_id::text, (oi.qty * s.quantity)::float8
		FROM order_item_combo_selections s
		JOIN order_items oi ON oi.id=s.order_item_id AND oi.organization_id=s.organization_id
		WHERE oi.order_id=$1::uuid AND oi.organization_id=$2::uuid
	`, orderID, s.OrganizationID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var productID string
		var qty float64
		if err := rows.Scan(&productID, &qty); err != nil {
			return nil, err
		}
		usage[productID] += qty
	}
	return usage, rows.Err()
}

// DeleteOrderItemAndSync elimina la línea, limpia rondas vacías, recalcula
// subtotal/total, sincroniza estados de rondas y pedido, y deja auditoría.
func (r *Orders) DeleteOrderItemAndSync(ctx context.Context, s scope, orderID, itemID, itemName string, itemQty float64, reason string) error {
	batch := &pgx.Batch{}
	batch.Queue(`
		DELETE FROM order_items
		WHERE id=$1::uuid AND order_id=$2::uuid AND organization_id=$3::uuid
	`, itemID, orderID, s.OrganizationID)
	batch.Queue(`
		DELETE FROM order_kitchen_rounds kr
		WHERE kr.order_id=$1::uuid AND kr.organization_id=$2::uuid AND kr.location_id=$3::uuid
		  AND NOT EXISTS(
		    SELECT 1 FROM order_items i
		    WHERE i.kitchen_round_id=kr.id AND i.organization_id=kr.organization_id
		  )
	`, orderID, s.OrganizationID, s.LocationID)
	batch.Queue(`
		UPDATE order_kitchen_rounds kr
		SET status=CASE
		  WHEN EXISTS(SELECT 1 FROM order_service_items si JOIN order_items i ON i.id=si.order_item_id AND i.organization_id=si.organization_id WHERE i.kitchen_round_id=kr.id AND i.organization_id=kr.organization_id AND si.status='preparando') THEN 'preparando'
		  WHEN EXISTS(SELECT 1 FROM order_service_items si JOIN order_items i ON i.id=si.order_item_id AND i.organization_id=si.organization_id WHERE i.kitchen_round_id=kr.id AND i.organization_id=kr.organization_id AND si.status='confirmado') THEN 'confirmado'
		  WHEN EXISTS(SELECT 1 FROM order_service_items si JOIN order_items i ON i.id=si.order_item_id AND i.organization_id=si.organization_id WHERE i.kitchen_round_id=kr.id AND i.organization_id=kr.organization_id AND si.status='nuevo') THEN 'nuevo'
		  ELSE 'listo' END,
		  updated_at=now()
		WHERE kr.order_id=$1::uuid AND kr.organization_id=$2::uuid AND kr.location_id=$3::uuid
	`, orderID, s.OrganizationID, s.LocationID)
	batch.Queue(`
		UPDATE orders o
		SET subtotal=COALESCE((SELECT sum(i.qty * i.unit_price) FROM order_items i WHERE i.order_id=o.id AND i.organization_id=o.organization_id), 0),
		    total=GREATEST(0, COALESCE((SELECT sum(i.qty * i.unit_price) FROM order_items i WHERE i.order_id=o.id AND i.organization_id=o.organization_id), 0) + o.delivery_fee - o.discount_total - o.courtesy_total),
		    updated_at=now()
		WHERE o.id=$1::uuid AND o.organization_id=$2::uuid AND o.location_id=$3::uuid
	`, orderID, s.OrganizationID, s.LocationID)
	batch.Queue(syncServiceStatusSQL, orderID, s.OrganizationID, s.LocationID)
	batch.Queue(`
		INSERT INTO audit_log(organization_id,location_id,user_id,action,entity_type,entity_id,reason,metadata)
		VALUES($1::uuid,$2::uuid,NULLIF($3,'')::uuid,'order.item.canceled','order',$4::uuid,NULLIF($5,''),
		  jsonb_build_object('orderItemId',$6::text,'name',$7::text,'qty',$8::float8))
	`, s.OrganizationID, s.LocationID, s.UserID, orderID, reason, itemID, itemName, itemQty)

	results := r.db(ctx).SendBatch(ctx, batch)
	defer results.Close()
	for range batch.Len() {
		if _, err := results.Exec(); err != nil {
			return orderError(err)
		}
	}
	return nil
}
