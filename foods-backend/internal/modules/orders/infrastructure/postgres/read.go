package postgres

import (
	"context"
	"github.com/foods-platform/foods-backend/internal/modules/orders/application"
	"github.com/foods-platform/foods-backend/internal/modules/orders/domain"
	"github.com/jackc/pgx/v5"
	"sort"
	"strings"
	"time"
)

// El orden depende del estado operativo, no de la cuenta. La expresión coincide
// con orders_operational_list_idx (000146), también para la paginación del historial.
const listOrderSQL = `CASE WHEN status IN ('entregado','cancelado') THEN 1 ELSE 0 END, created_at DESC`

// "abiertos" y "en_camino" se aceptan para clientes anteriores. La bandeja nueva
// filtra estados operativos; Por entregar también incluye los repartos en camino.
// finishedOrderSQL deja fuera de Pedidos lo entregado y pagado (saldo en cero): ya
// terminó en preparación y en cobro y se consulta en Ventas (2026-11-25). Lo pagado
// que aún se prepara (mostrador) sigue visible.
const finishedOrderSQL = ` AND NOT (status='entregado' AND paid_amount+0.00001 >= total)`

func listStatusSQL(parameter string) string {
	return `(` + parameter + `='' OR (` + parameter + `='abiertos' AND status<>'cancelado' AND (status<>'entregado' OR ((channel='salon' OR (channel='whatsapp' AND table_id IS NOT NULL)) AND completed_at IS NULL))) OR status=` + parameter + ` OR (` + parameter + `='listo' AND status='en_camino'))`
}

const pendingExternalOrdersSQL = `
	SELECT e.id::text,
	  COALESCE(NULLIF(btrim(e.payload->>'customerName'),''),'Cliente'),
	  COALESCE(e.payload->>'notes',''),
	  round(COALESCE(
	    NULLIF((e.payload->'amounts'->>'restaurantCollectMinor')::numeric,0),
	    (SELECT COALESCE(sum(((line->>'quantity')::numeric * (line->>'unitMinor')::numeric) - COALESCE((line->>'discountMinor')::numeric,0)),0)
	     FROM jsonb_array_elements(e.payload->'lines') line)
	  ) / 100.0, 2)::text,
	  to_char(e.received_at,'YYYY-MM-DD"T"HH24:MI:SSOF'),
	  to_char(e.updated_at,'YYYY-MM-DD"T"HH24:MI:SSOF'),
	  to_char(e.received_at,'YYYY-MM-DD"T"HH24:MI:SSTZH:TZM'),
	  COALESCE(NULLIF(btrim(cfg.name),''),NULLIF(btrim(t.name),''),c.provider),
	  COALESCE(e.payload->'amounts'->>'restaurantCollectMinor','')='0'
	FROM delivery_external_orders e
	JOIN delivery_catalog_connections c ON c.id=e.connection_id
	LEFT JOIN delivery_catalog_providers cfg ON cfg.code=c.provider
	LEFT JOIN third_parties t ON t.id=c.third_party_id AND t.organization_id=c.organization_id
	WHERE e.organization_id=$1 AND e.location_id=$2 AND e.status='received'
	  AND ($3='' OR COALESCE(e.payload->>'customerName','') ILIKE '%'||$3||'%'
	       OR COALESCE(cfg.name,'') ILIKE '%'||$3||'%'
	       OR COALESCE(t.name,'') ILIKE '%'||$3||'%'
	       OR c.provider ILIKE '%'||$3||'%')
	ORDER BY e.received_at DESC, e.id DESC
	LIMIT 100`

func (r *Orders) List(ctx context.Context, s scope, f application.Filter) (application.Page, error) {
	out := application.Page{Page: f.Page, PageSize: f.Size}
	page, size, q, channel, status := f.Page, f.Size, strings.TrimSpace(f.Query), f.Channel, f.Status
	// scopeWhere es búsqueda + canal; el estado se suma aparte para saber qué estados existen en ese alcance.
	scopeWhere := `organization_id=$1 AND location_id=$2 AND ($3='' OR code ILIKE '%'||$3||'%' OR customer_name ILIKE '%'||$3||'%' OR customer_phone ILIKE '%'||$3||'%') AND ($4='' OR channel=$4 OR ($4 IN ('recojo','mostrador') AND channel IN ('recojo','mostrador')) OR ($4='salon' AND channel='whatsapp'))` + finishedOrderSQL
	where := scopeWhere + ` AND ` + listStatusSQL("$5")
	prefix, source, itemPrefix, itemSource, ordering, columns := "", "orders", "", "orders", listOrderSQL, orderColumns
	if f.Attention {
		prefix, source = attentionCandidatesSQL, "attention_candidates AS orders"
		itemPrefix, itemSource, ordering = attentionOrdersSQL, "attention_orders AS orders", attentionOrderSQL
		columns += `,attention_reason,to_char(attention_since,'YYYY-MM-DD"T"HH24:MI:SSTZH:TZM')`
	}
	// Estados con al menos un pedido para la búsqueda y el canal actuales: una sonda EXISTS por estado del
	// catálogo usa el índice (organización, local, estado) sin recorrer todo el historial.
	catalog := make([]string, 0, len(domain.Statuses))
	for _, option := range domain.Statuses {
		if option["value"] != "en_camino" {
			catalog = append(catalog, option["value"])
		}
	}
	// Las cinco lecturas son independientes y van en un pgx.Batch: una ida y vuelta
	// en vez de cinco (Pedidos refresca el listado cada 10 s) y la misma instantánea.
	batch := &pgx.Batch{}
	batch.Queue(prefix+`SELECT count(*) FROM `+source+` WHERE `+where, s.OrganizationID, s.LocationID, q, channel, status)
	batch.Queue(itemPrefix+`SELECT `+columns+` FROM `+itemSource+` WHERE `+where+` ORDER BY `+ordering+` LIMIT $6 OFFSET $7`, s.OrganizationID, s.LocationID, q, channel, status, size, (page-1)*size)
	batch.Queue(prefix+`SELECT st FROM unnest($5::text[]) st WHERE EXISTS(SELECT 1 FROM `+source+` WHERE `+scopeWhere+` AND (status=st OR (st='listo' AND status='en_camino')))`, s.OrganizationID, s.LocationID, q, channel, catalog)
	batch.Queue(prefix+`SELECT channel, count(*) FROM `+source+` WHERE organization_id=$1 AND location_id=$2 AND ($3='' OR code ILIKE '%'||$3||'%' OR customer_name ILIKE '%'||$3||'%' OR customer_phone ILIKE '%'||$3||'%')`+finishedOrderSQL+` AND `+listStatusSQL("$4")+` GROUP BY channel`, s.OrganizationID, s.LocationID, q, status)
	batch.Queue(`
		SELECT p.currency_symbol
		FROM locations l
		JOIN organization_fiscal_profiles p
		  ON p.id=l.fiscal_profile_id AND p.organization_id=l.organization_id AND p.active
		WHERE l.id=$1 AND l.organization_id=$2 AND l.active
	`, s.LocationID, s.OrganizationID)
	batch.Queue(pendingExternalOrdersSQL, s.OrganizationID, s.LocationID, q)
	results := r.db(ctx).SendBatch(ctx, batch)
	defer results.Close()

	var total int
	if err := results.QueryRow().Scan(&total); err != nil {
		return out, err
	}
	items := []domain.Order{}
	rows, err := results.Query()
	if err != nil {
		return out, err
	}
	for rows.Next() {
		var attention domain.OrderAttention
		var extra []any
		if f.Attention {
			extra = []any{&attention.Reason, &attention.Since}
		}
		o, scanErr := scanOrder(rows, extra...)
		if scanErr != nil {
			rows.Close()
			return out, scanErr
		}
		if f.Attention {
			o.Attention = &attention
		}
		items = append(items, o)
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return out, err
	}
	present := map[string]bool{}
	statusRows, err := results.Query()
	if err != nil {
		return out, err
	}
	for statusRows.Next() {
		var st string
		if err = statusRows.Scan(&st); err != nil {
			statusRows.Close()
			return out, err
		}
		present[st] = true
	}
	statusRows.Close()
	if err = statusRows.Err(); err != nil {
		return out, err
	}
	out.PresentStatuses = present
	channelCounts := map[string]int{}
	countRows, err := results.Query()
	if err != nil {
		return out, err
	}
	for countRows.Next() {
		var ch string
		var n int
		if err = countRows.Scan(&ch, &n); err != nil {
			countRows.Close()
			return out, err
		}
		channelCounts[domain.ServiceChannel(ch)] += n
	}
	countRows.Close()
	if err = countRows.Err(); err != nil {
		return out, err
	}
	var currencySymbol string
	if err := results.QueryRow().Scan(&currencySymbol); err != nil {
		return out, err
	}
	pendingRows, err := results.Query()
	if err != nil {
		return out, err
	}
	pending := []domain.Order{}
	for pendingRows.Next() {
		var extID, customerName, notes, dishTotal, createdAt, updatedAt, attentionSince, providerName string
		var prepaid bool
		if err = pendingRows.Scan(&extID, &customerName, &notes, &dishTotal, &createdAt, &updatedAt, &attentionSince, &providerName, &prepaid); err != nil {
			pendingRows.Close()
			return out, err
		}
		o := domain.Order{
			ID: extID, Channel: "delivery", Origin: domain.OriginStandard, Status: "nuevo",
			AccountState: "open", CustomerName: customerName, Notes: notes,
			Subtotal: dishTotal, DeliveryFee: "0.00", Total: dishTotal,
			CreatedAt: createdAt, UpdatedAt: updatedAt,
			ExternalOrderID: extID, ExternalProviderName: providerName, ExternalPending: true,
			ExternalPrepaid:  prepaid,
			CollectedByNames: []string{},
		}
		if f.Attention {
			o.Attention = &domain.OrderAttention{Reason: "new", Since: attentionSince}
		}
		pending = append(pending, o)
	}
	pendingRows.Close()
	if err = pendingRows.Err(); err != nil {
		return out, err
	}
	if err = results.Close(); err != nil {
		return out, err
	}
	if len(pending) > 0 {
		statusMatchesNew := status == "" || status == "abiertos" || status == "nuevo"
		channelMatchesDelivery := channel == "" || channel == "delivery"
		if statusMatchesNew {
			channelCounts["delivery"] += len(pending)
		}
		if channelMatchesDelivery {
			present["nuevo"] = true
		}
		if statusMatchesNew && channelMatchesDelivery {
			total += len(pending)
			nativeItems := items
			if page > 1 {
				nativeRows, queryErr := r.db(ctx).Query(ctx, itemPrefix+`SELECT `+columns+` FROM `+itemSource+` WHERE `+where+` ORDER BY `+ordering+` LIMIT $6 OFFSET 0`,
					s.OrganizationID, s.LocationID, q, channel, status, page*size)
				if queryErr != nil {
					return out, queryErr
				}
				nativeItems = []domain.Order{}
				for nativeRows.Next() {
					var attention domain.OrderAttention
					var extra []any
					if f.Attention {
						extra = []any{&attention.Reason, &attention.Since}
					}
					o, scanErr := scanOrder(nativeRows, extra...)
					if scanErr != nil {
						nativeRows.Close()
						return out, scanErr
					}
					if f.Attention {
						o.Attention = &attention
					}
					nativeItems = append(nativeItems, o)
				}
				nativeRows.Close()
				if err = nativeRows.Err(); err != nil {
					return out, err
				}
			}
			merged := make([]domain.Order, 0, len(pending)+len(nativeItems))
			merged = append(merged, pending...)
			merged = append(merged, nativeItems...)
			sortMergedOrders(merged, f.Attention)
			start := (page - 1) * size
			if start >= len(merged) {
				items = []domain.Order{}
			} else {
				end := start + size
				if end > len(merged) {
					end = len(merged)
				}
				items = merged[start:end]
			}
		}
	}
	out.Items = items
	out.Total = total
	out.ChannelCounts = channelCounts
	out.CurrencySymbol = currencySymbol
	return out, nil
}

func parseOrderTime(value string) time.Time {
	for _, layout := range []string{time.RFC3339Nano, time.RFC3339, "2006-01-02T15:04:05-07", "2006-01-02T15:04:05Z07"} {
		if parsed, err := time.Parse(layout, value); err == nil {
			return parsed
		}
	}
	return time.Time{}
}

func attentionRank(o domain.Order) int {
	if o.Attention == nil {
		return 4
	}
	switch o.Attention.Reason {
	case "overdue":
		return 0
	case "ready":
		return 1
	case "new":
		return 2
	default:
		return 3
	}
}

func sortMergedOrders(items []domain.Order, attention bool) {
	sort.SliceStable(items, func(i, j int) bool {
		a, b := items[i], items[j]
		if attention {
			ra, rb := attentionRank(a), attentionRank(b)
			if ra != rb {
				return ra < rb
			}
			sa, sb := parseOrderTime(a.Attention.Since), parseOrderTime(b.Attention.Since)
			if !sa.Equal(sb) {
				return sa.Before(sb)
			}
			ca, cb := parseOrderTime(a.CreatedAt), parseOrderTime(b.CreatedAt)
			if !ca.Equal(cb) {
				return ca.Before(cb)
			}
			return a.ID < b.ID
		}
		fa := a.Status == "entregado" || a.Status == "cancelado"
		fb := b.Status == "entregado" || b.Status == "cancelado"
		if fa != fb {
			return !fa
		}
		ca, cb := parseOrderTime(a.CreatedAt), parseOrderTime(b.CreatedAt)
		if !ca.Equal(cb) {
			return ca.After(cb)
		}
		return a.ID > b.ID
	})
}
func (r *Orders) Floor(ctx context.Context, s scope) (domain.FloorSnapshot, error) {
	out := domain.FloorSnapshot{Items: []domain.FloorTable{}}
	batch := &pgx.Batch{}
	batch.Queue(`
		SELECT t.id,t.name,t.zone,t.seats,
		  o.id,COALESCE(o.code,''),COALESCE(o.channel,''),COALESCE(o.status,''),COALESCE(o.customer_id::text,''),COALESCE(o.customer_name,''),COALESCE(o.customer_phone,''),COALESCE(o.address,''),COALESCE(o.reference,''),COALESCE(o.table_id::text,''),'',COALESCE(o.notes,''),COALESCE(o.subtotal::text,'0'),COALESCE(o.delivery_fee::text,'0'),COALESCE(o.total::text,'0'),COALESCE(to_char(o.created_at,'YYYY-MM-DD"T"HH24:MI:SSOF'),''),COALESCE(to_char(o.updated_at,'YYYY-MM-DD"T"HH24:MI:SSOF'),''),
		  COALESCE(item_totals.item_count,0),COALESCE(payment_totals.paid,0)::text,COALESCE(to_char(o.completed_at,'YYYY-MM-DD"T"HH24:MI:SSOF'),''),
		  COALESCE(o.waiter_id::text,''),COALESCE(waiter.full_name,''),COALESCE(payment_totals.collectors,'{}'::text[]),COALESCE(to_char(o.bill_closed_at,'YYYY-MM-DD"T"HH24:MI:SSOF'),''),
		  COALESCE(o.revision::text,''),reservation.id::text,COALESCE(reservation.customer_name,''),COALESCE(reservation.status,''),
		  COALESCE(to_char(reservation.starts_at,'YYYY-MM-DD"T"HH24:MI:SSOF'),''),
		  COALESCE(to_char(reservation.starts_at+make_interval(mins=>reservation.duration_minutes),'YYYY-MM-DD"T"HH24:MI:SSOF'),''),
		  COALESCE(reservation.tolerance_minutes,0),
		  upcoming.id::text,COALESCE(upcoming.customer_name,''),COALESCE(upcoming.status,''),
		  COALESCE(to_char(upcoming.starts_at,'YYYY-MM-DD"T"HH24:MI:SSOF'),''),
		  COALESCE(to_char(upcoming.starts_at+make_interval(mins=>upcoming.duration_minutes),'YYYY-MM-DD"T"HH24:MI:SSOF'),''),
		  COALESCE(upcoming.tolerance_minutes,0)
		FROM tables t
		JOIN locations loc ON loc.id=t.location_id AND loc.organization_id=t.organization_id
		LEFT JOIN orders o
		  ON o.table_id=t.id
		 AND o.organization_id=t.organization_id
		 AND o.location_id=t.location_id
		 AND o.status<>'cancelado' AND (o.status<>'entregado' OR ((o.channel='salon' OR (o.channel='whatsapp' AND o.table_id IS NOT NULL)) AND o.completed_at IS NULL))
		LEFT JOIN users waiter ON waiter.id=o.waiter_id AND waiter.organization_id=o.organization_id
		LEFT JOIN LATERAL (
		 SELECT r.* FROM reservations r WHERE r.organization_id=t.organization_id AND r.location_id=t.location_id AND r.table_id=t.id
		 AND (r.order_id IS NULL OR r.order_id=o.id OR EXISTS(SELECT 1 FROM orders previous
		   WHERE previous.id=r.order_id AND previous.organization_id=r.organization_id AND previous.location_id=r.location_id AND previous.status='cancelado'))
		 AND (r.status='seated' OR (r.status IN ('pending','confirmed') AND r.starts_at<=now()
		   AND r.starts_at+make_interval(mins=>r.duration_minutes)>now()
		   AND r.starts_at+make_interval(mins=>r.tolerance_minutes)>now()))
		 ORDER BY CASE WHEN r.status='seated' THEN 0 ELSE 1 END,r.starts_at,r.id LIMIT 1
		) reservation ON true
		LEFT JOIN LATERAL (
		 SELECT r.* FROM reservations r WHERE r.organization_id=t.organization_id AND r.location_id=t.location_id AND r.table_id=t.id
		 AND loc.reservation_pre_notice_minutes>0
		 AND r.status IN ('pending','confirmed')
		 AND r.order_id IS NULL
		 AND r.starts_at>now()
		 AND r.starts_at-make_interval(mins=>loc.reservation_pre_notice_minutes)<=now()
		 ORDER BY r.starts_at,r.id LIMIT 1
		) upcoming ON true
		LEFT JOIN LATERAL (
		  SELECT COALESCE(sum(i.qty)::int,0) AS item_count
		  FROM order_items i
		  WHERE i.order_id=o.id AND i.organization_id=o.organization_id
		) item_totals ON o.id IS NOT NULL
		LEFT JOIN LATERAL (
		  SELECT COALESCE(sum(p.amount-COALESCE(refunds.refunded,0)),0) AS paid,
		    array_agg(DISTINCT collector.full_name ORDER BY collector.full_name) FILTER (WHERE collector.id IS NOT NULL) AS collectors
		  FROM payments p
		  JOIN users collector ON collector.id=p.created_by AND collector.organization_id=p.organization_id
		  LEFT JOIN LATERAL (
		    SELECT COALESCE(sum(pr.amount),0) AS refunded
		    FROM payment_refunds pr
		    WHERE pr.payment_id=p.id
		      AND pr.organization_id=p.organization_id
		      AND pr.location_id=p.location_id
		  ) refunds ON true
		  WHERE p.order_id=o.id
		    AND p.organization_id=o.organization_id
		    AND p.location_id=o.location_id
		) payment_totals ON o.id IS NOT NULL
		WHERE t.organization_id=$1 AND t.location_id=$2 AND t.active AND t.service_type='table'
		ORDER BY t.zone,t.name
	`, s.OrganizationID, s.LocationID)
	// One batch for the floor and its next time boundary; PostgreSQL now() is
	// shared by both statements. No per-table calls or periodic database writes.
	batch.Queue(`SELECT now(), min(boundary) FROM (
		SELECT CASE WHEN r.starts_at>now() THEN r.starts_at
		  ELSE LEAST(r.starts_at+make_interval(mins=>r.duration_minutes),
		             r.starts_at+make_interval(mins=>r.tolerance_minutes)) END AS boundary
		FROM reservations r JOIN tables t ON t.id=r.table_id
		  AND t.organization_id=r.organization_id AND t.location_id=r.location_id
		WHERE r.organization_id=$1 AND r.location_id=$2 AND t.active AND t.service_type='table'
		  AND r.status IN ('pending','confirmed') AND r.tolerance_minutes>0
		  AND LEAST(r.starts_at+make_interval(mins=>r.duration_minutes),
		            r.starts_at+make_interval(mins=>r.tolerance_minutes))>now()
		  AND (r.order_id IS NULL OR EXISTS(SELECT 1 FROM orders o WHERE o.id=r.order_id
		    AND o.organization_id=r.organization_id AND o.location_id=r.location_id
		    AND (o.status='cancelado' OR (o.status<>'entregado' OR o.completed_at IS NULL))))
		UNION ALL
		SELECT CASE
		  WHEN r.starts_at-make_interval(mins=>l.reservation_pre_notice_minutes)>now()
		    THEN r.starts_at-make_interval(mins=>l.reservation_pre_notice_minutes)
		  ELSE r.starts_at
		END AS boundary
		FROM reservations r
		JOIN locations l ON l.id=r.location_id AND l.organization_id=r.organization_id
		JOIN tables t ON t.id=r.table_id
		  AND t.organization_id=r.organization_id AND t.location_id=r.location_id
		WHERE r.organization_id=$1 AND r.location_id=$2 AND t.active AND t.service_type='table'
		  AND l.reservation_pre_notice_minutes>0
		  AND r.status IN ('pending','confirmed')
		  AND r.order_id IS NULL
		  AND r.starts_at>now()
	) boundaries`, s.OrganizationID, s.LocationID)
	results := r.db(ctx).SendBatch(ctx, batch)
	defer results.Close()
	rows, err := results.Query()
	if err != nil {
		return out, err
	}
	defer rows.Close()
	items := []domain.FloorTable{}
	for rows.Next() {
		var ft domain.FloorTable
		var o domain.Order
		var oid *string
		var paidText string
		var reservationID *string
		var reservation domain.FloorReservation
		var upcomingID *string
		var upcoming domain.FloorReservation
		if err = rows.Scan(
			&ft.ID, &ft.Name, &ft.Zone, &ft.Seats,
			&oid, &o.Code, &o.Channel, &o.Status, &o.CustomerID, &o.CustomerName, &o.CustomerPhone,
			&o.Address, &o.Reference, &o.TableID, &o.TableName, &o.Notes, &o.Subtotal, &o.DeliveryFee,
			&o.Total, &o.CreatedAt, &o.UpdatedAt, &o.ItemCount, &paidText, &o.CompletedAt, &o.WaiterID, &o.WaiterName, &o.CollectedByNames, &o.BillClosedAt,
			&o.Version, &reservationID, &reservation.CustomerName, &reservation.Status, &reservation.StartsAt, &reservation.EndsAt, &reservation.ToleranceMinutes,
			&upcomingID, &upcoming.CustomerName, &upcoming.Status, &upcoming.StartsAt, &upcoming.EndsAt, &upcoming.ToleranceMinutes,
		); err != nil {
			return out, err
		}
		if oid != nil {
			o.ID = *oid
			// A table becomes occupied when its active salon order is opened.
			// Keep this timestamp stable across edits, kitchen rounds and payments.
			ft.OccupiedSince = o.CreatedAt
			ft.PaidText = paidText
			ft.Order = &o
		}
		if reservationID != nil {
			reservation.ID = *reservationID
			ft.Reservation = &reservation
		}
		if upcomingID != nil {
			upcoming.ID = *upcomingID
			ft.UpcomingReservation = &upcoming
		}
		items = append(items, ft)
	}
	if err = rows.Err(); err != nil {
		return out, err
	}
	rows.Close()
	var observed time.Time
	var next *time.Time
	if err = results.QueryRow().Scan(&observed, &next); err != nil {
		return out, err
	}
	if err = results.Close(); err != nil {
		return out, err
	}
	out.Items = items
	out.ObservedAt = observed.UTC().Format(time.RFC3339Nano)
	if next != nil {
		out.NextChangeAt = next.UTC().Format(time.RFC3339Nano)
	}
	return out, nil
}
