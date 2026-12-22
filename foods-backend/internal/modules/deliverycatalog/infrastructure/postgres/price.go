package postgres

import (
	"context"
	"errors"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/jackc/pgx/v5"
)

const priceEnabled = `c.active AND cfg.enabled AND cfg.config_revision=c.verified_provider_revision AND c.verification->>'level'='declared'
 AND (c.verification #> '{contract,operations}') ? 'catalog.price'`

func (r *Repository) QueuePrice(ctx context.Context, s requestscope.Scope, id, publication, price string, providerRevision int64) error {
	tag, err := r.db.Exec(ctx, `WITH changed AS (
 UPDATE delivery_catalog_publications p SET desired_app_price=$5::text::numeric,price_revision=nextval('async_signal_revision_seq'),
 price_state='pending',price_attempts=0,price_last_error=NULL,updated_at=now()
 FROM delivery_catalog_connections c
 JOIN delivery_catalog_providers cfg ON cfg.code=c.provider
 JOIN third_parties t ON t.id=c.third_party_id AND t.organization_id=c.organization_id
 WHERE p.organization_id=$1 AND p.location_id=$2 AND p.connection_id=$3 AND p.id=$4
 AND c.id=p.connection_id AND p.status='published' AND cfg.config_revision=$6 AND `+priceEnabled+" AND "+eligible+`
 RETURNING p.id,p.price_revision
 )
 INSERT INTO async_signals(channel,scope,payload)
 SELECT 'delivery_price',id::text,jsonb_build_object('publicationId',id,'version',price_revision::text) FROM changed
 ON CONFLICT(channel,scope) DO UPDATE SET payload=EXCLUDED.payload,revision=nextval('async_signal_revision_seq'),
 attempts=0,next_attempt_at=now(),updated_at=now()`, s.OrganizationID, s.LocationID, id, publication, price, providerRevision)
	if err == nil && tag.RowsAffected() != 1 {
		return domain.ErrNotFound
	}
	return err
}

func (r *Repository) QueuePrices(ctx context.Context, s requestscope.Scope, id string, items []domain.BatchPriceItem, providerRevision int64) ([]domain.Publication, []domain.PriceTask, error) {
	if len(items) == 0 {
		return []domain.Publication{}, nil, nil
	}
	pubIDs := make([]string, len(items))
	prices := make([]string, len(items))
	for i, item := range items {
		pubIDs[i] = item.PublicationID
		prices[i] = item.AppPrice
	}
	batch := &pgx.Batch{}
	batch.Queue(`WITH input(publication_id, app_price) AS (
 SELECT * FROM unnest($4::text[]::uuid[], $5::text[]::numeric[])
 ),
 changed AS (
 UPDATE delivery_catalog_publications p SET desired_app_price=i.app_price,price_revision=nextval('async_signal_revision_seq'),
 price_state='pending',price_attempts=0,price_last_error=NULL,updated_at=now()
 FROM input i,
 delivery_catalog_connections c
 JOIN delivery_catalog_providers cfg ON cfg.code=c.provider
 JOIN third_parties t ON t.id=c.third_party_id AND t.organization_id=c.organization_id
 WHERE p.id=i.publication_id AND p.organization_id=$1 AND p.location_id=$2 AND p.connection_id=$3
 AND c.id=p.connection_id AND p.status='published' AND cfg.config_revision=$6 AND `+priceEnabled+" AND "+eligible+`
 RETURNING p.id,p.price_revision
 ),
 queued AS (
 INSERT INTO async_signals(channel,scope,payload)
 SELECT 'delivery_price',id::text,jsonb_build_object('publicationId',id,'version',price_revision::text) FROM changed
 ON CONFLICT(channel,scope) DO UPDATE SET payload=EXCLUDED.payload,revision=nextval('async_signal_revision_seq'),
 attempts=0,next_attempt_at=now(),updated_at=now()
 )
 SELECT id::text,price_revision::text FROM changed`, s.OrganizationID, s.LocationID, id, pubIDs, prices, providerRevision)
	batch.Queue(`SELECT `+publicationFields+` FROM delivery_catalog_publications p
 JOIN delivery_catalog_connections c ON c.id=p.connection_id
 WHERE p.connection_id=$3::uuid AND p.organization_id=$1::uuid AND p.location_id=$2::uuid
   AND p.id=ANY($4::text[]::uuid[])`, s.OrganizationID, s.LocationID, id, pubIDs)
	results := r.db.SendBatch(ctx, batch)
	defer results.Close()
	taskRows, err := results.Query()
	if err != nil {
		return nil, nil, err
	}
	tasks, err := pgx.CollectRows(taskRows, func(row pgx.CollectableRow) (domain.PriceTask, error) {
		var task domain.PriceTask
		err := row.Scan(&task.PublicationID, &task.Version)
		return task, err
	})
	if err != nil {
		return nil, nil, err
	}
	pubRows, err := results.Query()
	if err != nil {
		return nil, nil, err
	}
	allPubs, err := pgx.CollectRows(pubRows, func(row pgx.CollectableRow) (domain.Publication, error) { return readPublication(row) })
	if err != nil {
		return nil, nil, err
	}
	if err := results.Close(); err != nil {
		return nil, nil, err
	}
	changedSet := make(map[string]struct{}, len(tasks))
	for _, task := range tasks {
		changedSet[task.PublicationID] = struct{}{}
	}
	updated := make([]domain.Publication, 0, len(tasks))
	for _, pub := range allPubs {
		if _, ok := changedSet[pub.ID]; ok {
			updated = append(updated, pub)
		}
	}
	return updated, tasks, nil
}
func (r *Repository) PriceWork(ctx context.Context, id string, version int64) (domain.PriceWork, error) {
	var out domain.PriceWork
	err := r.db.QueryRow(ctx, `SELECT c.id::text,c.provider,c.external_connection_id::text,p.product_id::text,p.price_revision::text,p.desired_app_price::text
 FROM delivery_catalog_publications p JOIN delivery_catalog_connections c ON c.id=p.connection_id
 JOIN delivery_catalog_providers cfg ON cfg.code=c.provider
 JOIN third_parties t ON t.id=c.third_party_id AND t.organization_id=c.organization_id
 WHERE p.id=$1 AND p.price_revision=$2 AND p.price_state IN ('pending','retrying') AND p.status='published' AND `+priceEnabled+" AND "+eligible, id, version).
		Scan(&out.LocalConnectionID, &out.Provider, &out.Snapshot.ConnectionID, &out.Snapshot.ProductID, &out.Snapshot.Version, &out.Snapshot.AppPrice)
	if errors.Is(err, pgx.ErrNoRows) {
		err = domain.ErrNotFound
	}
	return out, err
}
func (r *Repository) StartPriceAttempt(ctx context.Context, id string, version, providerRevision, credentialRevision int64) (bool, error) {
	tag, err := r.db.Exec(ctx, `UPDATE delivery_catalog_publications p SET price_attempts=price_attempts+1
 FROM delivery_catalog_connections c
 JOIN delivery_catalog_providers cfg ON cfg.code=c.provider
 JOIN third_parties t ON t.id=c.third_party_id AND t.organization_id=c.organization_id
 WHERE p.id=$1 AND p.price_revision=$2 AND p.price_state IN ('pending','retrying') AND p.status='published'
 AND c.id=p.connection_id AND cfg.config_revision=$3 AND c.credential_revision=$4 AND `+priceEnabled+" AND "+eligible, id, version, providerRevision, credentialRevision)
	return tag.RowsAffected() == 1, err
}
func (r *Repository) RecordPriceAttempt(ctx context.Context, id string, version int64, state, reason string) error {
	_, err := r.db.Exec(ctx, `UPDATE delivery_catalog_publications SET price_state=$3,price_last_error=NULLIF($4,''),
 app_price=CASE WHEN $3='applied' THEN desired_app_price ELSE app_price END,
 desired_app_price=CASE WHEN $3='applied' THEN NULL ELSE desired_app_price END,
 price_confirmed_at=CASE WHEN $3='applied' THEN now() ELSE price_confirmed_at END,updated_at=now()
 WHERE id=$1 AND price_revision=$2 AND price_state NOT IN ('applied','superseded')`, id, version, state, reason)
	return err
}
