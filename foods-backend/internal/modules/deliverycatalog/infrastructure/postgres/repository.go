package postgres

import (
	"context"
	"errors"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Repository struct{ db *pgxpool.Pool }

func New(db *pgxpool.Pool) *Repository { return &Repository{db: db} }

const eligible = `t.active AND EXISTS (
 SELECT 1 FROM third_party_classifications a JOIN third_party_types k
   ON k.id=a.type_id AND k.organization_id=a.organization_id
 WHERE a.third_party_id=t.id AND a.organization_id=t.organization_id AND a.active AND k.code='DELIVERY' AND k.active
)`

const connectionFields = `c.id::text,c.third_party_id::text,c.provider,c.business_name,c.external_connection_id::text,c.location_id::text`
const publicationFields = `p.id::text,p.connection_id::text,p.product_id::text,p.app_price::text,p.status,
 p.name,p.description,p.is_available,c.external_connection_id::text,p.location_id::text`

func (r *Repository) Workspace(ctx context.Context, s requestscope.Scope, productIDs []string) (domain.Workspace, error) {
	out := domain.Workspace{Connections: []domain.Connection{}, Publications: []domain.Publication{}}
	rows, err := r.db.Query(ctx, `SELECT `+connectionFields+` FROM delivery_catalog_connections c
 JOIN third_parties t ON t.id=c.third_party_id AND t.organization_id=c.organization_id
 WHERE c.organization_id=$1 AND c.location_id=$2 AND `+eligible+` ORDER BY c.provider`, s.OrganizationID, s.LocationID)
	if err != nil {
		return out, err
	}
	out.Connections, err = pgx.CollectRows(rows, func(row pgx.CollectableRow) (domain.Connection, error) { return readConnection(row) })
	if err != nil || len(productIDs) == 0 || len(out.Connections) == 0 {
		return out, err
	}
	rows, err = r.db.Query(ctx, `SELECT `+publicationFields+` FROM delivery_catalog_publications p
 JOIN delivery_catalog_connections c ON c.id=p.connection_id
 JOIN third_parties t ON t.id=c.third_party_id AND t.organization_id=c.organization_id
 WHERE p.organization_id=$1 AND p.location_id=$2 AND p.product_id=ANY($3::text[]::uuid[]) AND `+eligible,
		s.OrganizationID, s.LocationID, productIDs)
	if err != nil {
		return out, err
	}
	out.Publications, err = pgx.CollectRows(rows, func(row pgx.CollectableRow) (domain.Publication, error) { return readPublication(row) })
	return out, err
}

func (r *Repository) EligibleCompany(ctx context.Context, s requestscope.Scope, company string) (bool, error) {
	var found bool
	err := r.db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM third_parties t
 WHERE t.organization_id=$1 AND t.id=$2 AND `+eligible+`)`, s.OrganizationID, company).Scan(&found)
	return found, err
}

func (r *Repository) Connection(ctx context.Context, s requestscope.Scope, id string) (domain.Connection, error) {
	return readConnection(r.db.QueryRow(ctx, `SELECT `+connectionFields+` FROM delivery_catalog_connections c
 JOIN third_parties t ON t.id=c.third_party_id AND t.organization_id=c.organization_id
 WHERE c.id=$1 AND c.organization_id=$2 AND c.location_id=$3 AND `+eligible, id, s.OrganizationID, s.LocationID))
}

func (r *Repository) SaveConnection(ctx context.Context, s requestscope.Scope, link domain.Connection) (domain.Connection, error) {
	out, err := readConnection(r.db.QueryRow(ctx, `INSERT INTO delivery_catalog_connections AS c
 (organization_id,location_id,third_party_id,provider,external_connection_id,business_name)
 SELECT $1,$2,t.id,$4,$5,$6 FROM third_parties t WHERE t.id=$3 AND t.organization_id=$1 AND `+eligible+`
 ON CONFLICT (location_id,provider) DO UPDATE SET business_name=EXCLUDED.business_name
 WHERE c.third_party_id=EXCLUDED.third_party_id AND c.external_connection_id=EXCLUDED.external_connection_id
 RETURNING `+connectionFields, s.OrganizationID, s.LocationID, link.CompanyID, link.Provider, link.RemoteID, link.BusinessName))
	var pgErr *pgconn.PgError
	if errors.Is(err, domain.ErrNotFound) || (errors.As(err, &pgErr) && pgErr.Code == "23505") {
		return out, domain.ErrLinkConflict
	}
	return out, err
}

func (r *Repository) PutPublication(ctx context.Context, s requestscope.Scope, p domain.Publication) (domain.Publication, error) {
	_, err := r.db.Exec(ctx, `INSERT INTO delivery_catalog_publications AS p
 (connection_id,organization_id,location_id,product_id,name,description,app_price,is_available)
 VALUES ($1,$2,$3,$4,$5,$6,$7::text::numeric,$8)
 ON CONFLICT (connection_id,product_id) DO UPDATE SET status='pending',updated_at=now()
 WHERE p.status IN ('pending','failed')`, p.ConnectionID, s.OrganizationID, s.LocationID, p.ProductID, p.Name, p.Description, p.AppPrice, p.IsAvailable)
	if err != nil {
		return domain.Publication{}, err
	}
	return readPublication(r.db.QueryRow(ctx, `SELECT `+publicationFields+` FROM delivery_catalog_publications p
 JOIN delivery_catalog_connections c ON c.id=p.connection_id
 WHERE p.connection_id=$1 AND p.product_id=$2 AND p.organization_id=$3 AND p.location_id=$4`,
		p.ConnectionID, p.ProductID, s.OrganizationID, s.LocationID))
}

func (r *Repository) Publication(ctx context.Context, id string) (domain.Publication, error) {
	return readPublication(r.db.QueryRow(ctx, `SELECT `+publicationFields+` FROM delivery_catalog_publications p
 JOIN delivery_catalog_connections c ON c.id=p.connection_id
 JOIN third_parties t ON t.id=c.third_party_id AND t.organization_id=c.organization_id
 WHERE p.id=$1 AND `+eligible, id))
}

func (r *Repository) Confirm(ctx context.Context, in domain.Confirmation) error {
	result, err := r.db.Exec(ctx, `UPDATE delivery_catalog_publications p
 SET status=$4,updated_at=now() FROM delivery_catalog_connections c
 WHERE c.id=p.connection_id AND c.provider='warigoo' AND c.external_connection_id=$1
 AND p.id=$2 AND p.product_id=$3 AND p.status <> 'published' AND p.status <> $4`,
		in.ConnectionID, in.PublicationID, in.ExternalProductID, in.Status)
	if err != nil || result.RowsAffected() > 0 {
		return err
	}
	var exists bool
	err = r.db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM delivery_catalog_publications p
 JOIN delivery_catalog_connections c ON c.id=p.connection_id
 WHERE c.provider='warigoo' AND c.external_connection_id=$1 AND p.id=$2 AND p.product_id=$3)`,
		in.ConnectionID, in.PublicationID, in.ExternalProductID).Scan(&exists)
	if err == nil && !exists {
		return domain.ErrNotFound
	}
	return err
}

func (r *Repository) Fail(ctx context.Context, id string) error {
	_, err := r.db.Exec(ctx, `UPDATE delivery_catalog_publications SET status='failed',updated_at=now()
 WHERE id=$1 AND status='pending'`, id)
	return err
}

func readConnection(row pgx.Row) (domain.Connection, error) {
	var out domain.Connection
	err := row.Scan(&out.ID, &out.CompanyID, &out.Provider, &out.BusinessName, &out.RemoteID, &out.LocationID)
	if errors.Is(err, pgx.ErrNoRows) {
		err = domain.ErrNotFound
	}
	return out, err
}

func readPublication(row pgx.Row) (domain.Publication, error) {
	var out domain.Publication
	err := row.Scan(&out.ID, &out.ConnectionID, &out.ProductID, &out.AppPrice, &out.Status,
		&out.Name, &out.Description, &out.IsAvailable, &out.RemoteID, &out.LocationID)
	if errors.Is(err, pgx.ErrNoRows) {
		err = domain.ErrNotFound
	}
	return out, err
}
