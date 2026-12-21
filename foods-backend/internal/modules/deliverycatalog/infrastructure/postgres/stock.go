package postgres

import (
	"context"
	"errors"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/jackc/pgx/v5"
)

const stockEnabled = `c.active AND c.stock_sync_enabled AND cfg.enabled AND cfg.config_revision=c.verified_provider_revision
 AND c.verification->>'level'='declared' AND (c.verification #> '{contract,operations}') ? 'inventory.availability'`

func (r *Repository) StockWork(ctx context.Context, id string, revision int64) (domain.StockWork, error) {
	var out domain.StockWork
	err := r.db.QueryRow(ctx, `SELECT st.desired_revision,c.provider,p.organization_id::text,p.location_id::text,
 c.external_connection_id::text,p.product_id::text,c.id::text,
 CASE WHEN product.quantity_control='inventory' THEN COALESCE(ii.unit,'unit') ELSE 'portion' END
 FROM delivery_catalog_stock_state st
 JOIN delivery_catalog_publications p ON p.id=st.publication_id
 JOIN products product ON product.id=p.product_id AND product.organization_id=p.organization_id
 JOIN delivery_catalog_connections c ON c.id=p.connection_id
 JOIN third_parties t ON t.id=c.third_party_id AND t.organization_id=c.organization_id
 JOIN delivery_catalog_providers cfg ON cfg.code=c.provider
 LEFT JOIN inventory_items ii ON ii.product_id=product.id AND ii.organization_id=product.organization_id AND ii.active
 WHERE p.id=$1 AND st.desired_revision=$2 AND st.state IN ('pending','retrying') AND p.status='published' AND `+stockEnabled+" AND "+eligible,
		id, revision).Scan(&out.Revision, &out.Provider, &out.OrganizationID, &out.LocationID, &out.ConnectionID, &out.ProductID, &out.LocalConnectionID, &out.Unit)
	if errors.Is(err, pgx.ErrNoRows) {
		err = domain.ErrNotFound
	}
	return out, err
}

func (r *Repository) StartStockAttempt(ctx context.Context, id string, version, configRevision, credentialRevision int64) (bool, error) {
	tag, err := r.db.Exec(ctx, `UPDATE delivery_catalog_stock_state st SET attempts=st.attempts+1,updated_at=now()
 FROM delivery_catalog_publications p
 JOIN delivery_catalog_connections c ON c.id=p.connection_id
 JOIN delivery_catalog_providers cfg ON cfg.code=c.provider
 JOIN third_parties t ON t.id=c.third_party_id AND t.organization_id=c.organization_id
 WHERE st.publication_id=$1 AND p.id=st.publication_id AND desired_revision=$2 AND state IN ('pending','retrying')
 AND p.status='published' AND cfg.config_revision=$3 AND c.credential_revision=$4 AND `+stockEnabled+" AND "+eligible, id, version, configRevision, credentialRevision)
	return tag.RowsAffected() == 1, err
}

func (r *Repository) RecordStockAttempt(ctx context.Context, id string, version int64, state, reason string) error {
	_, err := r.db.Exec(ctx, `UPDATE delivery_catalog_stock_state
 SET state=$3,last_error=NULLIF($4,''),updated_at=now(),
     acknowledged_revision=CASE WHEN $3 IN ('applied','superseded') THEN $2 ELSE acknowledged_revision END,
     confirmed_at=CASE WHEN $3='applied' THEN now() ELSE confirmed_at END
 WHERE publication_id=$1 AND desired_revision=$2 AND state NOT IN ('applied','superseded')`, id, version, state, reason)
	return err
}

func (r *Repository) StockSummary(ctx context.Context, s requestscope.Scope, id string) (domain.StockSummary, error) {
	var out domain.StockSummary
	err := r.db.QueryRow(ctx, `SELECT COUNT(*) FILTER(WHERE st.state IN ('pending','retrying')),
 COUNT(*) FILTER(WHERE st.state='failed'),max(st.confirmed_at)
 FROM delivery_catalog_stock_state st JOIN delivery_catalog_publications p ON p.id=st.publication_id
 WHERE p.connection_id=$1 AND p.organization_id=$2 AND p.location_id=$3`, id, s.OrganizationID, s.LocationID).
		Scan(&out.Pending, &out.Failed, &out.Confirmed)
	return out, err
}

func (r *Repository) QueueStock(ctx context.Context, s requestscope.Scope, id string) error {
	_, err := r.db.Exec(ctx, "SELECT enqueue_delivery_catalog_stock($1,$2,NULL,$3)", s.OrganizationID, s.LocationID, id)
	return err
}
