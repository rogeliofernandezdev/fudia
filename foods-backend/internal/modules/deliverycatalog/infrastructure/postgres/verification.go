package postgres

import (
	"context"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

func (r *Repository) SaveProviderVerification(ctx context.Context, code string, revision int64, result domain.Verification) error {
	tag, err := r.db.Exec(ctx, `UPDATE delivery_catalog_providers
 SET verification=$3 WHERE code=$1 AND config_revision=$2
 AND (verification IS NULL OR (verification->>'checkedAt')::timestamptz <= $4)`, code, revision, result, result.CheckedAt)
	if err == nil && tag.RowsAffected() == 0 {
		return domain.ErrNotFound
	}
	return err
}

func (r *Repository) SaveConnectionVerification(ctx context.Context, s requestscope.Scope, id string, revision, credentialRevision int64, result domain.Verification) error {
	tag, err := r.db.Exec(ctx, `UPDATE delivery_catalog_connections c
 SET verification=$5,verified_provider_revision=$4
 FROM third_parties t, delivery_catalog_providers p
 WHERE c.id=$1 AND c.organization_id=$2 AND c.location_id=$3 AND t.id=c.third_party_id
 AND t.organization_id=c.organization_id AND p.code=c.provider AND p.config_revision=$4 AND c.credential_revision=$7
 AND (c.verification IS NULL OR c.verified_provider_revision IS DISTINCT FROM $4
      OR (c.verification->>'checkedAt')::timestamptz <= $6) AND `+eligible,
		id, s.OrganizationID, s.LocationID, revision, result, result.CheckedAt, credentialRevision)
	if err == nil && tag.RowsAffected() == 0 {
		return domain.ErrNotFound
	}
	return err
}

func (r *Repository) SetConnectionSettings(ctx context.Context, s requestscope.Scope, id string, active, stock *bool) (domain.Connection, error) {
	result, err := readConnection(r.db.QueryRow(ctx, `UPDATE delivery_catalog_connections c
 SET active=COALESCE($4,c.active),stock_sync_enabled=COALESCE($5,c.stock_sync_enabled)
 FROM third_parties t WHERE c.id=$1 AND c.organization_id=$2 AND c.location_id=$3 AND t.id=c.third_party_id
 AND t.organization_id=c.organization_id
 AND ($5::boolean IS DISTINCT FROM true OR EXISTS (
   SELECT 1 FROM delivery_catalog_providers cfg
   WHERE cfg.code=c.provider AND cfg.enabled AND cfg.config_revision=c.verified_provider_revision AND c.verification->>'level'='declared'
     AND (c.verification #> '{contract,operations}') ? 'inventory.availability'
 )) AND `+eligible+` RETURNING `+connectionFields,
		id, s.OrganizationID, s.LocationID, active, stock))
	if err == domain.ErrNotFound && stock != nil && *stock {
		return result, domain.ErrStockUnsupported
	}
	return result, err
}
