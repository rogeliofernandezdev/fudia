package postgres

import (
	"context"
	"errors"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

const providerWriteFields = "code,name,price_step_cents,api_origin,enabled,key_version,nonce,encrypted_credentials"
const providerFields = providerWriteFields + ",config_revision,verification"

func (r *Repository) Providers(ctx context.Context) ([]domain.ProviderConfig, error) {
	rows, err := r.db.Query(ctx, "SELECT code,name,price_step_cents,api_origin,enabled,verification FROM delivery_catalog_providers ORDER BY name,code")
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (domain.ProviderConfig, error) {
		var out domain.ProviderConfig
		err := row.Scan(&out.Code, &out.Name, &out.PriceStepCents, &out.Origin, &out.Enabled, &out.Verification)
		return out, err
	})
}

func (r *Repository) Provider(ctx context.Context, code string) (domain.ProviderConfig, error) {
	return readProvider(r.db.QueryRow(ctx, "SELECT "+providerFields+" FROM delivery_catalog_providers WHERE code=$1", code))
}

func (r *Repository) SaveProvider(ctx context.Context, config domain.ProviderConfig, create bool) (domain.ProviderConfig, error) {
	args := []any{config.Code, config.Name, config.PriceStepCents, config.Origin, config.Enabled, config.KeyVersion, config.Nonce, config.Sealed}
	stmt := `UPDATE delivery_catalog_providers
 SET name=$2,price_step_cents=$3,api_origin=$4,enabled=$5,
     key_version=COALESCE(NULLIF($6,0),key_version),nonce=COALESCE($7,nonce),
     encrypted_credentials=COALESCE($8,encrypted_credentials),
     config_revision=config_revision+CASE WHEN $6<>0 THEN 1 ELSE 0 END,
     verification=CASE WHEN $6<>0 THEN NULL ELSE verification END
 WHERE code=$1 AND (api_origin=$4 OR $6<>0) RETURNING `
	if create {
		stmt = "INSERT INTO delivery_catalog_providers (" + providerWriteFields + ") VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING "
	}
	out, err := readProvider(r.db.QueryRow(ctx, stmt+providerFields, args...))
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		return out, domain.ErrLinkConflict
	}
	return out, err
}

func readProvider(row pgx.Row) (domain.ProviderConfig, error) {
	var out domain.ProviderConfig
	err := row.Scan(&out.Code, &out.Name, &out.PriceStepCents, &out.Origin, &out.Enabled, &out.KeyVersion, &out.Nonce, &out.Sealed, &out.Revision, &out.Verification)
	if errors.Is(err, pgx.ErrNoRows) {
		err = domain.ErrNotFound
	}
	return out, err
}
