package postgres

import (
	"context"
	"errors"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/jackc/pgx/v5"
)

const settlementFields = `e.id::text,o.code,e.received_at,e.payload->'amounts',e.payload->'lines',
 COALESCE((SELECT jsonb_agg(COALESCE(e.product_snapshots->(line.value->>'externalProductId')->>'name',p.name,'') ORDER BY line.ordinality)
 FROM jsonb_array_elements(e.payload->'lines') WITH ORDINALITY line(value,ordinality)
 LEFT JOIN products p ON p.organization_id=e.organization_id AND p.id=(line.value->>'externalProductId')::uuid),'[]'::jsonb),
 COALESCE((SELECT jsonb_agg(e.product_snapshots->(line.value->>'externalProductId')->'localPriceMinor' ORDER BY line.ordinality)
 FROM jsonb_array_elements(e.payload->'lines') WITH ORDINALITY line(value,ordinality)),'[]'::jsonb),
 CASE WHEN st.external_order_id IS NOT NULL THEN jsonb_build_object('currency',st.currency,'confirmedMinor',st.confirmed_minor,
 'adjustmentMinor',st.adjustment_minor,'reference',st.reference,'confirmedAt',st.confirmed_at) END`
const settlementSource = ` FROM delivery_external_orders e JOIN orders o ON o.id=e.order_id
 AND o.organization_id=e.organization_id AND o.location_id=e.location_id
 LEFT JOIN delivery_order_settlements st ON st.external_order_id=e.id
 WHERE e.organization_id=$1 AND e.location_id=$2 AND e.connection_id=$3 AND e.status='accepted'`

func (r *Repository) Settlements(ctx context.Context, s requestscope.Scope, id string, page, size int) (domain.SettlementPage, error) {
	var out domain.SettlementPage
	rows, err := r.db.Query(ctx, "SELECT "+settlementFields+",count(*) OVER()"+settlementSource+
		" ORDER BY e.received_at DESC,e.id LIMIT $4 OFFSET $5", s.OrganizationID, s.LocationID, id, size, (page-1)*size)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var row domain.SettlementEntry
		err := rows.Scan(&row.ID, &row.OrderCode, &row.ReceivedAt, &row.Amounts, &row.Lines, &row.ProductNames, &row.ProductLocalPrices, &row.Recorded, &out.Total)
		if err != nil {
			return out, err
		}
		out.Items = append(out.Items, row)
	}
	return out, rows.Err()
}
func (r *Repository) Settlement(ctx context.Context, s requestscope.Scope, id, order string) (domain.SettlementEntry, error) {
	var out domain.SettlementEntry
	err := r.db.QueryRow(ctx, "SELECT "+settlementFields+settlementSource+" AND e.id=$4", s.OrganizationID, s.LocationID, id, order).
		Scan(&out.ID, &out.OrderCode, &out.ReceivedAt, &out.Amounts, &out.Lines, &out.ProductNames, &out.ProductLocalPrices, &out.Recorded)
	if errors.Is(err, pgx.ErrNoRows) {
		err = domain.ErrNotFound
	}
	return out, err
}
func (r *Repository) ConfirmSettlement(ctx context.Context, s requestscope.Scope, id, order string, in domain.SettlementConfirmation) (domain.SettlementEntry, error) {
	_, err := r.db.Exec(ctx, `WITH locked AS (SELECT e.id FROM delivery_external_orders e
 WHERE e.organization_id=$1 AND e.location_id=$2 AND e.connection_id=$3 AND e.id=$4 AND e.status='accepted'
 AND e.payload->'amounts'->>'currency'=$5 FOR UPDATE)
 INSERT INTO delivery_order_settlements(external_order_id,currency,confirmed_minor,adjustment_minor,reference,recorded_by)
 SELECT locked.id,$5,$6,$7,$8,$9 FROM locked
 ON CONFLICT (external_order_id) DO NOTHING`, s.OrganizationID, s.LocationID, id, order, in.Currency, *in.ConfirmedMinor, in.AdjustmentMinor, in.Reference, s.UserID)
	if err != nil {
		return domain.SettlementEntry{}, err
	}
	out, err := r.Settlement(ctx, s, id, order)
	if err == nil && (out.Recorded == nil || out.Recorded.Currency != in.Currency || *out.Recorded.ConfirmedMinor != *in.ConfirmedMinor ||
		out.Recorded.AdjustmentMinor != in.AdjustmentMinor || out.Recorded.Reference != in.Reference) {
		err = domain.ErrOrderConflict
	}
	return out, err
}
