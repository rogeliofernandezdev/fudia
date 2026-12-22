package postgres

import (
	"context"
	"errors"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/jackc/pgx/v5"
)

const orderProgressEnabled = `c.active AND cfg.enabled AND cfg.config_revision=c.verified_provider_revision AND c.verification->>'level'='declared'
 AND (c.verification #> '{contract,operations}') ? 'orders.status'`

// OrderProgress lee el avance que se informa a la plataforma. «Entregado» en
// Fudia significa entregado al repartidor, no al cliente: se informa como
// 'dispatched' y desde ahí el recorrido y la entrega final son de la plataforma.
func (r *Repository) OrderProgress(ctx context.Context, id string, revision int64) (domain.OrderProgressWork, error) {
	var out domain.OrderProgressWork
	err := r.db.QueryRow(ctx, `SELECT c.id::text,c.provider,c.external_connection_id::text,e.external_order_id,st.desired_revision::text,
 CASE
   WHEN e.status='rejected' THEN 'rejected'
   WHEN e.status='cancelled' OR o.status='cancelado' THEN 'cancelled'
   WHEN o.status IN ('entregado','en_camino') THEN 'dispatched'
   WHEN o.status='listo' THEN 'ready'
   WHEN o.status='preparando' THEN 'preparing'
   ELSE 'accepted'
 END, COALESCE(e.decision_reason,''),
 COALESCE((SELECT jsonb_object_agg(p.product_id::text,ss.desired_revision::text)
 FROM delivery_catalog_publications p JOIN delivery_catalog_stock_state ss ON ss.publication_id=p.id
 WHERE p.connection_id=e.connection_id AND EXISTS (SELECT 1 FROM jsonb_array_elements(e.payload->'lines') line
 WHERE line->>'externalProductId'=p.product_id::text)), '{}'::jsonb)
 FROM delivery_order_status_state st JOIN delivery_external_orders e ON e.id=st.receipt_id
 JOIN delivery_catalog_connections c ON c.id=e.connection_id
 JOIN third_parties t ON t.id=c.third_party_id AND t.organization_id=c.organization_id
 JOIN delivery_catalog_providers cfg ON cfg.code=c.provider
 LEFT JOIN orders o ON o.id=e.order_id AND o.organization_id=e.organization_id AND o.location_id=e.location_id
 WHERE st.receipt_id=$1 AND st.desired_revision=$2 AND st.state IN ('pending','retrying') AND `+orderProgressEnabled+" AND "+eligible, id, revision).
		Scan(&out.LocalConnectionID, &out.Provider, &out.Snapshot.ConnectionID, &out.Snapshot.ExternalOrderID, &out.Snapshot.Version, &out.Snapshot.Status, &out.Snapshot.Reason, &out.Snapshot.InventoryVersions)
	if errors.Is(err, pgx.ErrNoRows) {
		err = domain.ErrNotFound
	}
	return out, err
}
func (r *Repository) StartOrderProgress(ctx context.Context, id string, revision, providerRevision, credentialRevision int64) (bool, error) {
	tag, err := r.db.Exec(ctx, `UPDATE delivery_order_status_state st SET attempts=attempts+1,updated_at=now()
 FROM delivery_external_orders e JOIN delivery_catalog_connections c ON c.id=e.connection_id
 JOIN delivery_catalog_providers cfg ON cfg.code=c.provider
 JOIN third_parties t ON t.id=c.third_party_id AND t.organization_id=c.organization_id
 WHERE st.receipt_id=$1 AND e.id=st.receipt_id AND desired_revision=$2 AND state IN ('pending','retrying')
 AND cfg.config_revision=$3 AND c.credential_revision=$4 AND `+orderProgressEnabled+" AND "+eligible, id, revision, providerRevision, credentialRevision)
	return tag.RowsAffected() == 1, err
}
func (r *Repository) RecordOrderProgress(ctx context.Context, id string, revision int64, state, reason string) error {
	_, err := r.db.Exec(ctx, `UPDATE delivery_order_status_state SET state=$3,last_error=NULLIF($4,''),updated_at=now(),
 acknowledged_revision=CASE WHEN $3 IN ('applied','superseded') THEN $2 ELSE acknowledged_revision END,
 confirmed_at=CASE WHEN $3='applied' THEN now() ELSE confirmed_at END
 WHERE receipt_id=$1 AND desired_revision=$2 AND state NOT IN ('applied','superseded')`, id, revision, state, reason)
	return err
}
