package postgres

import (
	"context"
	"encoding/json"
	"errors"

	menucontracts "github.com/foods-platform/foods-backend/internal/modules/menu/contracts"
	"github.com/foods-platform/foods-backend/internal/modules/orders/application"
	"github.com/foods-platform/foods-backend/internal/modules/orders/domain"
	"github.com/jackc/pgx/v5"
)

// Las lecturas del detalle se encolan en un pgx.Batch: con la base remota cada
// consulta suelta agrega una ida y vuelta. Firestore distribuye los cambios.
// Un batch fuera de transacción corre en una transacción implícita, así que las
// líneas, combos, modificadores y cobros se leen de la misma instantánea.

const itemsSQL = `SELECT i.id,COALESCE(i.product_id::text,''),i.name,i.qty::text,i.unit_price::text,i.note,i.item_type,COALESCE(b.discount,0)::text,COALESCE(b.free_qty,0)::text
 FROM order_items i LEFT JOIN (
 SELECT bi.order_item_id,sum(bi.amount) FILTER(WHERE ob.kind='discount') AS discount,
 sum(bi.qty) FILTER(WHERE ob.kind='courtesy' OR ob.percentage=100) AS free_qty
 FROM order_benefit_items bi JOIN order_benefits ob ON ob.id=bi.benefit_id AND ob.organization_id=bi.organization_id
 WHERE ob.order_id=$1 AND ob.organization_id=$2 AND ob.voided_at IS NULL GROUP BY bi.order_item_id
 ) b ON b.order_item_id=i.id
 WHERE i.order_id=$1 AND i.organization_id=$2 AND ($3='' OR i.kitchen_round_id::text=$3) ORDER BY i.created_at,i.id`

const itemSelectionsSQL = `
	SELECT s.order_item_id::text,s.group_id::text,s.group_name,s.option_product_id::text,s.option_name,s.surcharge::text
	FROM order_item_combo_selections s
	JOIN order_items i ON i.id=s.order_item_id AND i.organization_id=s.organization_id
	WHERE i.order_id=$1 AND i.organization_id=$2
	  AND ($3='' OR i.kitchen_round_id::text=$3)
	ORDER BY s.created_at,s.id`

const itemModifiersSQL = `
	SELECT m.order_item_id::text,m.group_id::text,m.group_name,
	       m.option_id::text,m.option_name,m.surcharge::text
	FROM order_item_modifier_selections m
	JOIN order_items i ON i.id=m.order_item_id AND i.organization_id=m.organization_id
	WHERE i.order_id=$1 AND i.organization_id=$2
	  AND ($3='' OR i.kitchen_round_id::text=$3)
	ORDER BY m.created_at,m.id`

const serviceItemsSQL = `SELECT id::text,order_item_id::text,COALESCE(product_id::text,''),name,qty::text,destination,status FROM order_service_items WHERE organization_id=$1 AND order_id=$2 ORDER BY created_at,id`

const orderNetPaidSQL = `
	SELECT COALESCE(sum(
	  p.amount-COALESCE((SELECT sum(pr.amount) FROM payment_refunds pr WHERE pr.payment_id=p.id AND pr.organization_id=p.organization_id AND pr.location_id=p.location_id),0)
	),0)::float8
	FROM payments p
	WHERE p.order_id=$1 AND p.organization_id=$2 AND p.location_id=$3`

var serviceStatusLabels = map[string]string{"nuevo": "Sin enviar", "confirmado": "Pendiente", "preparando": "Preparando", "listo": "Por entregar", "entregado": "Entregado"}

// Read-only payment projection, scoped to the same company, location and order as the detail.
const orderPaymentReferencesSQL = `
	SELECT COALESCE(jsonb_agg(jsonb_build_object(
	  'methodName',pm.name,'reference',btrim(p.reference)
	) ORDER BY p.created_at,p.id),'[]'::jsonb)
	FROM payments p
	JOIN payment_methods pm ON pm.organization_id=p.organization_id AND pm.code=p.method
	WHERE p.order_id=$1 AND p.organization_id=$2 AND p.location_id=$3
	  AND btrim(p.reference)<>''`

func queueItems(batch *pgx.Batch, s scope, orderID, roundID string) {
	batch.Queue(itemsSQL, orderID, s.OrganizationID, roundID)
	batch.Queue(itemSelectionsSQL, orderID, s.OrganizationID, roundID)
	batch.Queue(itemModifiersSQL, orderID, s.OrganizationID, roundID)
}

// readItems lee, en orden, los tres resultados que encola queueItems.
func readItems(results pgx.BatchResults) ([]domain.OrderItem, error) {
	items := []domain.OrderItem{}
	indexByID := map[string]int{}
	rows, err := results.Query()
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var it domain.OrderItem
		if err := rows.Scan(&it.ID, &it.ProductID, &it.Name, &it.Qty, &it.UnitPrice, &it.Note, &it.ItemType, &it.DiscountAmount, &it.FreeQty); err != nil {
			rows.Close()
			return nil, err
		}
		indexByID[it.ID] = len(items)
		items = append(items, it)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	if rows, err = results.Query(); err != nil {
		return nil, err
	}
	for rows.Next() {
		var itemID string
		var sel domain.OrderItemSelection
		if err := rows.Scan(&itemID, &sel.GroupID, &sel.GroupName, &sel.ProductID, &sel.Name, &sel.Surcharge); err != nil {
			rows.Close()
			return nil, err
		}
		if idx, ok := indexByID[itemID]; ok {
			items[idx].Selections = append(items[idx].Selections, sel)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	if rows, err = results.Query(); err != nil {
		return nil, err
	}
	for rows.Next() {
		var itemID string
		var modifier domain.OrderItemModifier
		if err := rows.Scan(&itemID, &modifier.GroupID, &modifier.GroupName, &modifier.OptionID, &modifier.Name, &modifier.Surcharge); err != nil {
			rows.Close()
			return nil, err
		}
		if idx, ok := indexByID[itemID]; ok {
			items[idx].Modifiers = append(items[idx].Modifiers, modifier)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return items, nil
}

func readServiceItems(results pgx.BatchResults) ([]domain.OrderServiceItem, error) {
	rows, err := results.Query()
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []domain.OrderServiceItem{}
	for rows.Next() {
		var item domain.OrderServiceItem
		if err = rows.Scan(&item.ID, &item.OrderItemID, &item.ProductID, &item.Name, &item.Qty, &item.Destination, &item.Status); err != nil {
			return nil, err
		}
		for _, destination := range menucontracts.ServiceDestinations {
			if destination["value"] == item.Destination {
				item.DestinationLabel = destination["shortLabel"]
			}
		}
		item.StatusLabel = serviceStatusLabels[item.Status]
		items = append(items, item)
	}
	return items, rows.Err()
}

// closeBatch cierra los resultados y conserva el primer error.
func closeBatch(results pgx.BatchResults, err error) error {
	if closeErr := results.Close(); err == nil {
		err = closeErr
	}
	return err
}

// Items lee las líneas con sus combos y modificadores en una ida y vuelta.
func (r *Orders) Items(ctx context.Context, s scope, orderID, roundID string) ([]domain.OrderItem, error) {
	batch := &pgx.Batch{}
	queueItems(batch, s, orderID, roundID)
	results := r.db(ctx).SendBatch(ctx, batch)
	items, err := readItems(results)
	if err = closeBatch(results, err); err != nil {
		return nil, err
	}
	return items, nil
}

func (r *Orders) ServiceItems(ctx context.Context, s scope, orderID string) ([]domain.OrderServiceItem, error) {
	batch := &pgx.Batch{}
	batch.Queue(serviceItemsSQL, s.OrganizationID, orderID)
	results := r.db(ctx).SendBatch(ctx, batch)
	items, err := readServiceItems(results)
	if err = closeBatch(results, err); err != nil {
		return nil, err
	}
	return items, nil
}

func (r *Orders) NetPaid(ctx context.Context, s scope, orderID string) (float64, error) {
	var paid float64
	err := r.db(ctx).QueryRow(ctx, orderNetPaidSQL, orderID, s.OrganizationID, s.LocationID).Scan(&paid)
	return paid, err
}

// Detail lee el pedido, sus entregas, sus líneas y lo cobrado neto en una sola
// ida y vuelta (antes eran seis consultas secuenciales). Devuelve ErrNotFound si
// el pedido no pertenece a la empresa y local.
func (r *Orders) Detail(ctx context.Context, s scope, id string) (domain.Order, float64, error) {
	batch := &pgx.Batch{}
	o, paid, err := r.readDetail(ctx, s, id, batch)
	if errors.Is(err, application.ErrNotFound) {
		return r.externalDetail(ctx, s, id)
	}
	return o, paid, err
}

func (r *Orders) externalDetail(ctx context.Context, s scope, id string) (domain.Order, float64, error) {
	var extID, extStatus, linkedOrderID, customerName, notes, dishTotal, createdAt, updatedAt, providerName string
	var itemsRaw []byte
	var prepaid bool
	err := r.db(ctx).QueryRow(ctx, `
		SELECT e.id::text, e.status, COALESCE(e.order_id::text,''),
		  COALESCE(NULLIF(btrim(e.payload->>'customerName'),''),'Cliente'),
		  COALESCE(e.payload->>'notes',''),
		  round(COALESCE(
		    NULLIF((e.payload->'amounts'->>'restaurantCollectMinor')::numeric,0),
		    (SELECT COALESCE(sum(((line->>'quantity')::numeric * (line->>'unitMinor')::numeric) - COALESCE((line->>'discountMinor')::numeric,0)),0)
		     FROM jsonb_array_elements(e.payload->'lines') line)
		  ) / 100.0, 2)::text,
		  to_char(e.received_at,'YYYY-MM-DD"T"HH24:MI:SSOF'),
		  to_char(e.updated_at,'YYYY-MM-DD"T"HH24:MI:SSOF'),
		  COALESCE(NULLIF(btrim(cfg.name),''),NULLIF(btrim(t.name),''),c.provider),
		  COALESCE(e.payload->'amounts'->>'restaurantCollectMinor','')='0',
		  COALESCE((SELECT jsonb_agg(jsonb_build_object(
		    'id', line.ordinality::text,
		    'productId', COALESCE(line.value->>'externalProductId',''),
		    'name', COALESCE(e.product_snapshots->(line.value->>'externalProductId')->>'name', p.name, 'Plato'),
		    'qty', COALESCE(line.value->>'quantity','1'),
		    'unitPrice', round(COALESCE((line.value->>'unitMinor')::numeric, 0) / 100.0, 2)::text,
		    'note', COALESCE(line.value->>'note',''),
		    'itemType', 'product'
		  ) ORDER BY line.ordinality)
		  FROM jsonb_array_elements(e.payload->'lines') WITH ORDINALITY line(value,ordinality)
		  LEFT JOIN products p ON p.organization_id=e.organization_id AND p.id=(line.value->>'externalProductId')::uuid),'[]'::jsonb)
		FROM delivery_external_orders e
		JOIN delivery_catalog_connections c ON c.id=e.connection_id
		LEFT JOIN delivery_catalog_providers cfg ON cfg.code=c.provider
		LEFT JOIN third_parties t ON t.id=c.third_party_id AND t.organization_id=c.organization_id
		WHERE e.id=$1 AND e.organization_id=$2 AND e.location_id=$3`,
		id, s.OrganizationID, s.LocationID).Scan(&extID, &extStatus, &linkedOrderID, &customerName, &notes, &dishTotal, &createdAt, &updatedAt, &providerName, &prepaid, &itemsRaw)
	if err != nil {
		return domain.Order{}, 0, orderError(err)
	}
	if extStatus == "accepted" && linkedOrderID != "" {
		return r.readDetail(ctx, s, linkedOrderID, &pgx.Batch{})
	}
	var items []domain.OrderItem
	if len(itemsRaw) > 0 {
		if err = json.Unmarshal(itemsRaw, &items); err != nil {
			return domain.Order{}, 0, err
		}
	}
	status := "cancelado"
	if extStatus == "received" {
		status = "nuevo"
	}
	return domain.Order{
		ID: extID, Channel: "delivery", Origin: domain.OriginStandard, Status: status,
		AccountState: "open", CustomerName: customerName, Notes: notes,
		Subtotal: dishTotal, DeliveryFee: "0.00", Total: dishTotal,
		CreatedAt: createdAt, UpdatedAt: updatedAt, Items: items,
		ExternalOrderID: extID, ExternalProviderName: providerName, ExternalPending: extStatus == "received",
		CollectedByNames: []string{}, ExternalPrepaid: prepaid,
	}, 0, nil
}

// Totals, service status and the canonical response share one ordered batch.
// Every read sees the preceding writes inside the caller's transaction.
func (r *Orders) AppendDetail(ctx context.Context, s scope, id string, added float64) (domain.Order, float64, error) {
	batch := &pgx.Batch{}
	batch.Queue(`UPDATE orders SET subtotal=subtotal+$4,total=total+$4,updated_at=now() WHERE id=$1 AND organization_id=$2 AND location_id=$3`, id, s.OrganizationID, s.LocationID, added)
	batch.Queue(syncServiceStatusSQL, id, s.OrganizationID, s.LocationID)
	return r.readDetail(ctx, s, id, batch)
}

func (r *Orders) readDetail(ctx context.Context, s scope, id string, batch *pgx.Batch) (domain.Order, float64, error) {
	writes := batch.Len()
	batch.Queue(`SELECT `+orderColumns+` FROM orders WHERE id=$1 AND organization_id=$2 AND location_id=$3`, id, s.OrganizationID, s.LocationID)
	batch.Queue(serviceItemsSQL, s.OrganizationID, id)
	queueItems(batch, s, id, "")
	batch.Queue(orderNetPaidSQL, id, s.OrganizationID, s.LocationID)
	batch.Queue(orderPaymentReferencesSQL, id, s.OrganizationID, s.LocationID)
	results := r.db(ctx).SendBatch(ctx, batch)
	for range writes {
		if _, err := results.Exec(); err != nil {
			return domain.Order{}, 0, orderError(closeBatch(results, err))
		}
	}
	var paid float64
	o, err := scanOrder(results.QueryRow())
	if err == nil {
		o.ServiceItems, err = readServiceItems(results)
	}
	if err == nil {
		o.Items, err = readItems(results)
	}
	if err == nil {
		err = results.QueryRow().Scan(&paid)
	}
	if err == nil {
		err = results.QueryRow().Scan(&o.PaymentReferences)
	}
	if err = closeBatch(results, err); err != nil {
		return domain.Order{}, 0, orderError(err)
	}
	return o, paid, nil
}
