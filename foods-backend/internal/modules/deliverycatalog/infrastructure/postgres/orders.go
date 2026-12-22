package postgres

import (
	"bytes"
	"context"
	"errors"
	"fmt"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/platform/database"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

const receiptSource = ` FROM delivery_external_orders e
 JOIN delivery_catalog_connections c ON c.id=e.connection_id
 JOIN organizations org ON org.id=e.organization_id
 LEFT JOIN delivery_catalog_providers cfg ON cfg.code=c.provider
 LEFT JOIN third_parties t ON t.id=c.third_party_id AND t.organization_id=c.organization_id
 LEFT JOIN locations loc ON loc.id=e.location_id AND loc.organization_id=e.organization_id
 LEFT JOIN organization_fiscal_profiles fp ON fp.id=loc.fiscal_profile_id AND fp.organization_id=loc.organization_id AND fp.active
 LEFT JOIN orders o ON o.id=e.order_id AND o.organization_id=e.organization_id AND o.location_id=e.location_id `
const receiptFields = `e.id::text,e.status,COALESCE(e.order_id::text,''),COALESCE(o.status,''),
 COALESCE(e.decision_reason,''),c.business_name,COALESCE(NULLIF(btrim(cfg.name),''),NULLIF(btrim(t.name),''),c.provider),org.currency,COALESCE(fp.currency_symbol,org.currency),e.received_at,e.payload,e.payload_digest,e.organization_id::text,e.location_id::text,
 COALESCE((SELECT jsonb_agg(COALESCE(e.product_snapshots->(line.value->>'externalProductId')->>'name',p.name,'') ORDER BY line.ordinality)
 FROM jsonb_array_elements(e.payload->'lines') WITH ORDINALITY line(value,ordinality)
 LEFT JOIN products p ON p.organization_id=e.organization_id AND p.id=(line.value->>'externalProductId')::uuid),'[]'::jsonb),
 COALESCE((SELECT jsonb_agg(e.product_snapshots->(line.value->>'externalProductId')->'localPriceMinor' ORDER BY line.ordinality)
 FROM jsonb_array_elements(e.payload->'lines') WITH ORDINALITY line(value,ordinality)),'[]'::jsonb)`

func (r *Repository) SetOrderCredential(ctx context.Context, s requestscope.Scope, id string, digest []byte) error {
	tag, err := r.db.Exec(ctx, `UPDATE delivery_catalog_connections c SET order_token_digest=$4 FROM third_parties t
 WHERE c.id=$1 AND c.organization_id=$2 AND c.location_id=$3 AND t.id=c.third_party_id
 AND t.organization_id=c.organization_id AND `+eligible, id, s.OrganizationID, s.LocationID, digest)
	var conflict *pgconn.PgError
	if errors.As(err, &conflict) && conflict.Code == "23505" {
		return domain.ErrOrderCredential
	}
	if err == nil && tag.RowsAffected() != 1 {
		return domain.ErrNotFound
	}
	return err
}

const orderLinkReady = `c.active AND cfg.enabled AND ` + eligible

func (r *Repository) AuthenticateOrderConnection(ctx context.Context, provider, remote string, digest []byte) (string, error) {
	var id string
	err := r.db.QueryRow(ctx, `SELECT c.id::text FROM delivery_catalog_connections c
 JOIN third_parties t ON t.id=c.third_party_id AND t.organization_id=c.organization_id
 JOIN delivery_catalog_providers cfg ON cfg.code=c.provider
 WHERE c.provider=$1 AND c.external_connection_id=$2 AND c.order_token_digest=$3 AND `+orderLinkReady, provider, remote, digest).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		err = domain.ErrNotFound
	}
	return id, err
}

func (r *Repository) ReceiveExternalOrder(ctx context.Context, link string, token []byte, in domain.ExternalOrderInput, digest []byte) (domain.ExternalOrder, bool, error) {
	ids := make([]string, len(in.Lines))
	for i, line := range in.Lines {
		ids[i] = line.ProductID
	}
	tag, err := r.db.Exec(ctx, `INSERT INTO delivery_external_orders(connection_id,organization_id,location_id,external_order_id,payload,payload_digest,product_snapshots)
 SELECT c.id,c.organization_id,c.location_id,$2,$3,$4,
 COALESCE((SELECT jsonb_object_agg(p.id::text,jsonb_build_object('name',p.name,'localPriceMinor',round(p.price*100)::bigint))
 FROM products p WHERE p.organization_id=c.organization_id AND p.id=ANY($6::text[]::uuid[])), '{}'::jsonb) FROM delivery_catalog_connections c
 JOIN third_parties t ON t.id=c.third_party_id AND t.organization_id=c.organization_id
 JOIN delivery_catalog_providers cfg ON cfg.code=c.provider
 WHERE c.id=$1 AND c.order_token_digest=$5 AND `+orderLinkReady+`
 AND NOT EXISTS (SELECT 1 FROM unnest($6::text[]::uuid[]) AS ids(product_id)
 WHERE NOT EXISTS (SELECT 1 FROM delivery_catalog_publications p WHERE p.connection_id=c.id
 AND p.product_id=ids.product_id AND p.status='published'))
 ON CONFLICT(connection_id,external_order_id) DO NOTHING`, link, in.ExternalID, in, digest, token, ids)
	if err != nil {
		return domain.ExternalOrder{}, false, err
	}
	out, stored, err := readExternalOrder(r.db.QueryRow(ctx, `SELECT `+receiptFields+receiptSource+
		" WHERE e.connection_id=$1 AND e.external_order_id=$2 AND c.order_token_digest=$3", link, in.ExternalID, token))
	if errors.Is(err, domain.ErrNotFound) {
		return out, false, domain.ErrOrderProduct
	}
	if err != nil {
		return out, false, err
	}
	if !bytes.Equal(stored, digest) {
		return out, false, domain.ErrOrderConflict
	}
	return out, tag.RowsAffected() == 1, nil
}

func (r *Repository) ExternalOrder(ctx context.Context, link, key string) (domain.ExternalOrder, error) {
	out, _, err := readExternalOrder(r.db.QueryRow(ctx, "SELECT "+receiptFields+receiptSource+
		" WHERE e.connection_id=$1 AND e.external_order_id=$2", link, key))
	return out, err
}

func (r *Repository) ScopedExternalOrder(ctx context.Context, s requestscope.Scope, id string) (domain.ExternalOrder, error) {
	out, _, err := readExternalOrder(r.db.QueryRow(ctx, "SELECT "+receiptFields+receiptSource+
		" WHERE e.id=$1 AND e.organization_id=$2 AND e.location_id=$3", id, s.OrganizationID, s.LocationID))
	return out, err
}

func (r *Repository) ExternalOrders(ctx context.Context, s requestscope.Scope) ([]domain.ExternalOrder, error) {
	rows, err := r.db.Query(ctx, "SELECT "+receiptFields+receiptSource+
		" WHERE e.organization_id=$1 AND e.location_id=$2 AND e.status='received' ORDER BY e.received_at DESC,e.id LIMIT 100",
		s.OrganizationID, s.LocationID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (domain.ExternalOrder, error) {
		out, _, err := readExternalOrder(row)
		return out, err
	})
}

func (r *Repository) DecideExternalOrder(ctx context.Context, s requestscope.Scope, id, state, orderID, reason string) error {
	exec := database.ExecutorFor(ctx, r.db)
	tag, err := exec.Exec(ctx, `UPDATE delivery_external_orders SET status=$4,order_id=NULLIF($5,'')::uuid,decision_reason=NULLIF($6,''),updated_at=now()
 WHERE id=$1 AND organization_id=$2 AND location_id=$3 AND status='received'`, id, s.OrganizationID, s.LocationID, state, orderID, reason)
	if err != nil || tag.RowsAffected() == 1 {
		return err
	}
	if state == "rejected" {
		var exists bool
		err = exec.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM delivery_external_orders WHERE id=$1 AND organization_id=$2 AND location_id=$3 AND status='rejected' AND decision_reason=$4)`, id, s.OrganizationID, s.LocationID, reason).Scan(&exists)
		if exists || err != nil {
			return err
		}
	}
	return domain.ErrOrderConflict
}

func (r *Repository) CancelExternalOrder(ctx context.Context, link, id, reason string) error {
	tag, err := r.db.Exec(ctx, `UPDATE delivery_external_orders SET status='cancelled',decision_reason=$3,updated_at=now()
 WHERE connection_id=$1 AND external_order_id=$2 AND status='received'`, link, id, reason)
	if err != nil || tag.RowsAffected() == 1 {
		return err
	}
	out, err := r.ExternalOrder(ctx, link, id)
	if err != nil {
		return err
	}
	if out.Status == "cancelled" && out.Reason == reason {
		return nil
	}
	return domain.ErrOrderConflict
}

func readExternalOrder(row pgx.Row) (domain.ExternalOrder, []byte, error) {
	var out domain.ExternalOrder
	var digest []byte
	err := row.Scan(&out.ID, &out.Status, &out.OrderID, &out.OrderStatus, &out.Reason, &out.Business, &out.ProviderName, &out.Currency, &out.CurrencySymbol, &out.ReceivedAt, &out.Input, &digest, &out.OrganizationID, &out.LocationID, &out.ProductNames, &out.ProductLocalPrices)
	if errors.Is(err, pgx.ErrNoRows) {
		return out, nil, domain.ErrNotFound
	}
	if err != nil {
		return out, nil, fmt.Errorf("read received order: %w", err)
	}
	return out, digest, nil
}

func (r *Repository) CancelApprovedExternalOrder(ctx context.Context, link, id, order, reason string) error {
	exec := database.ExecutorFor(ctx, r.db)
	var locked string
	if err := exec.QueryRow(ctx, "SELECT id::text FROM delivery_external_orders WHERE connection_id=$1 AND external_order_id=$2 AND order_id=$3 FOR UPDATE", link, id, order).Scan(&locked); err != nil {
		return err
	}
	tag, err := exec.Exec(ctx, `UPDATE delivery_external_orders e SET status='cancelled',decision_reason=$4,updated_at=now()
 WHERE e.connection_id=$1 AND e.external_order_id=$2 AND e.order_id=$3 AND e.status='accepted'
 AND NOT EXISTS (SELECT 1 FROM delivery_order_settlements st WHERE st.external_order_id=e.id)`, link, id, order, reason)
	if err != nil || tag.RowsAffected() == 1 {
		return err
	}
	var duplicate bool
	err = exec.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM delivery_external_orders WHERE connection_id=$1 AND external_order_id=$2 AND order_id=$3
 AND status='cancelled' AND decision_reason=$4)`, link, id, order, reason).Scan(&duplicate)
	if err == nil && !duplicate {
		return domain.ErrOrderConflict
	}
	return err
}
