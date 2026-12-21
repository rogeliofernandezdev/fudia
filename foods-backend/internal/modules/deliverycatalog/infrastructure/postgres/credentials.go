package postgres

import (
	"context"
	"errors"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

func (r *Repository) ConnectionCredential(ctx context.Context, id, provider string) (domain.ConnectionCredential, error) {
	var out domain.ConnectionCredential
	err := r.db.QueryRow(ctx, `SELECT c.credential_revision,c.outbound_key_version,c.outbound_nonce,c.outbound_ciphertext,COALESCE(c.api_base_path,''),c.order_token_digest
 FROM delivery_catalog_connections c JOIN third_parties t ON t.id=c.third_party_id AND t.organization_id=c.organization_id
 WHERE c.id=$1 AND c.provider=$2 AND `+eligible, id, provider).
		Scan(&out.Revision, &out.KeyVersion, &out.Nonce, &out.Sealed, &out.BasePath, &out.OrderDigest)
	if errors.Is(err, pgx.ErrNoRows) {
		err = domain.ErrNotFound
	}
	return out, err
}
func (r *Repository) SetOutboundCredential(ctx context.Context, s requestscope.Scope, id string, in domain.ConnectionCredential) error {
	return setOutboundCredential(ctx, r.db, s, id, in)
}

func setOutboundCredential(ctx context.Context, db interface {
	Exec(context.Context, string, ...any) (pgconn.CommandTag, error)
}, s requestscope.Scope, id string, in domain.ConnectionCredential) error {
	tag, err := db.Exec(ctx, `UPDATE delivery_catalog_connections c SET outbound_key_version=$4,outbound_nonce=$5,outbound_ciphertext=$6,
 api_base_path=NULLIF($7,''),
 credential_revision=credential_revision+1,verification=NULL,verified_provider_revision=NULL
 FROM third_parties t WHERE c.id=$1 AND c.organization_id=$2 AND c.location_id=$3 AND t.id=c.third_party_id
 AND t.organization_id=c.organization_id AND ($8::bytea IS NULL OR c.order_token_digest IS DISTINCT FROM $8)
 AND `+eligible, id, s.OrganizationID, s.LocationID, in.KeyVersion, in.Nonce, in.Sealed, in.BasePath, in.TokenDigest)
	if err == nil && tag.RowsAffected() != 1 {
		return domain.ErrNotFound
	}
	return err
}
