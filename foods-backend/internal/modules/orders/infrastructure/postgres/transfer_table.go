package postgres

import (
	"context"

	"github.com/foods-platform/foods-backend/internal/modules/orders/application"
	"github.com/foods-platform/foods-backend/internal/platform/database"
	"github.com/jackc/pgx/v5"
)

func (r *Orders) OrderTableID(ctx context.Context, s scope, id string) (string, error) {
	var tableID string
	err := r.db(ctx).QueryRow(ctx, `
		SELECT COALESCE(table_id::text,'')
		FROM orders
		WHERE id=$1::uuid AND organization_id=$2::uuid AND location_id=$3::uuid
	`, database.UUIDArg(id), s.OrganizationID, s.LocationID).Scan(&tableID)
	return tableID, orderError(err)
}

func (r *Orders) LockTransferTables(ctx context.Context, s scope, fromTableID, toTableID string) (string, string, string, error) {
	rows, err := r.db(ctx).Query(ctx, `
		SELECT id::text, name, service_type, active
		FROM tables
		WHERE organization_id=$1::uuid AND location_id=$2::uuid
		  AND id IN ($3::uuid, $4::uuid)
		ORDER BY id
		FOR UPDATE
	`, s.OrganizationID, s.LocationID, database.UUIDArg(fromTableID), database.UUIDArg(toTableID))
	if err != nil {
		return "", "", "", orderError(err)
	}
	defer rows.Close()

	var fromName, toName, toServiceType string
	var toFound, toActive bool
	for rows.Next() {
		var id, name, serviceType string
		var active bool
		if err := rows.Scan(&id, &name, &serviceType, &active); err != nil {
			return "", "", "", orderError(err)
		}
		if id == fromTableID {
			fromName = name
		}
		if id == toTableID {
			toFound = true
			toActive = active
			toName = name
			toServiceType = serviceType
		}
	}
	if err := rows.Err(); err != nil {
		return "", "", "", orderError(err)
	}
	if !toFound || !toActive {
		return "", "", "", application.ErrNotFound
	}
	return fromName, toName, toServiceType, nil
}

func (r *Orders) TableOccupiedByOther(ctx context.Context, s scope, tableID, excludeOrderID string) (bool, error) {
	var occupied bool
	err := r.db(ctx).QueryRow(ctx, `
		SELECT EXISTS(
			SELECT 1
			FROM orders
			WHERE organization_id=$1::uuid AND location_id=$2::uuid AND table_id=$3::uuid
			  AND id<>$4::uuid
			  AND status<>'cancelado'
			  AND (status<>'entregado' OR ((channel='salon' OR (channel='whatsapp' AND table_id IS NOT NULL)) AND completed_at IS NULL))
		)
	`, s.OrganizationID, s.LocationID, database.UUIDArg(tableID), database.UUIDArg(excludeOrderID)).Scan(&occupied)
	return occupied, orderError(err)
}

func (r *Orders) TransferOrderTable(ctx context.Context, s scope, orderID, fromTableID, toTableID, fromName, toName string) error {
	batch := &pgx.Batch{}
	batch.Queue(`
		UPDATE orders
		SET table_id=$4::uuid, updated_at=now()
		WHERE id=$1::uuid AND organization_id=$2::uuid AND location_id=$3::uuid
	`, orderID, s.OrganizationID, s.LocationID, toTableID)
	batch.Queue(`
		UPDATE staff_notices
		SET table_id=$4::uuid
		WHERE organization_id=$2::uuid AND location_id=$3::uuid AND order_id=$1::uuid
	`, orderID, s.OrganizationID, s.LocationID, toTableID)
	batch.Queue(`
		UPDATE concierge_order_requests
		SET table_id=$4::uuid
		WHERE organization_id=$2::uuid AND location_id=$3::uuid AND order_id=$1::uuid
	`, orderID, s.OrganizationID, s.LocationID, toTableID)
	batch.Queue(`
		INSERT INTO audit_log(organization_id,location_id,user_id,action,entity_type,entity_id,metadata)
		VALUES($1::uuid,$2::uuid,NULLIF($3,'')::uuid,'order.table_transferred','order',$4::uuid,
		  jsonb_build_object(
		    'fromTableId',$5::text,
		    'fromTableName',$6::text,
		    'toTableId',$7::text,
		    'toTableName',$8::text
		  ))
	`, s.OrganizationID, s.LocationID, s.UserID, orderID, fromTableID, fromName, toTableID, toName)

	results := r.db(ctx).SendBatch(ctx, batch)
	defer results.Close()
	for i := 0; i < batch.Len(); i++ {
		if _, err := results.Exec(); err != nil {
			return orderError(err)
		}
	}
	return nil
}
