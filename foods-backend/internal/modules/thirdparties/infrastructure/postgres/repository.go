package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/foods-platform/foods-backend/internal/modules/thirdparties/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/database"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

type scope = requestscope.Scope
type Repository struct{ pool *pgxpool.Pool }

func New(pool *pgxpool.Pool) *Repository { return &Repository{pool: pool} }
func (r *Repository) db(ctx context.Context) database.Executor {
	return database.ExecutorFor(ctx, r.pool)
}

func storage(err error) error {
	if err == nil {
		return nil
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return apperror.New(apperror.Conflict, "third_party_changed", "El registro cambió o ya no está disponible. Actualiza los datos.")
	}
	var pg *pgconn.PgError
	if errors.As(err, &pg) {
		switch pg.ConstraintName {
		case "third_parties_fiscal_idx":
			return apperror.New(apperror.Conflict, "duplicate_third_party_document", "Ya existe una empresa con ese documento fiscal. Búscala para reutilizarla.")
		case "third_parties_verified_delivery_document":
			return apperror.New(apperror.Conflict, "verified_delivery_document", "El RUC de esta central debe conciliarse en Plataforma.")
		case "third_party_types_name_idx":
			return apperror.New(apperror.Conflict, "duplicate_third_party_classification", "Ya existe una clasificación con ese nombre. Revisa también las inactivas.")
		case "third_parties_country_code_fkey":
			return apperror.New(apperror.Invalid, "invalid_third_party_country", "Selecciona un país fiscal del catálogo.")
		}
	}
	return apperror.Wrap(apperror.Unavailable, "third_parties_unavailable", "No pudimos completar la operación de empresas externas.", err)
}

const localFiscalCountry = `SELECT coalesce(f.country_code,o.country_code) FROM locations l
	JOIN organizations o ON o.id=l.organization_id
	LEFT JOIN organization_fiscal_profiles f ON f.organization_id=l.organization_id AND f.id=l.fiscal_profile_id
	WHERE l.organization_id=$1 AND l.id=`

func (r *Repository) FiscalCountry(ctx context.Context, s scope, id string) (string, error) {
	var country string
	query := `SELECT coalesce(t.country_code,(` + localFiscalCountry + `$2)) FROM third_parties t
		WHERE t.organization_id=$1 AND t.id=$3`
	args := []any{s.OrganizationID, s.LocationID, id}
	if id == "" {
		query = localFiscalCountry + `$2`
		args = args[:2]
	}
	err := r.db(ctx).QueryRow(ctx, query, args...).Scan(&country)
	return country, storage(err)
}

const typeJSON = `jsonb_build_object('id',t.id,'name',t.name,'description',t.description,'active',t.active,'system',t.is_system,'version',t.version::text)`

func (r *Repository) List(ctx context.Context, s scope, f domain.Filter) (domain.Page, error) {
	var out domain.Page
	var raw []byte
	var doc domain.Document
	if f.Document != nil {
		doc = *f.Document
	}
	q := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(f.Query)
	if f.Types == nil {
		f.Types = []string{}
	}
	documentMatch := "p.document_normalized=NULLIF($6,'')"
	if f.DocumentPrefix {
		documentMatch = "p.document_normalized LIKE $6||'%'"
	}
	err := r.db(ctx).QueryRow(ctx, `
	WITH matched AS MATERIALIZED (
		SELECT p.* FROM third_parties p WHERE p.organization_id=$1
			AND ($2='' OR p.name ILIKE '%'||$2||'%' OR p.trade_name ILIKE '%'||$2||'%' OR p.document_normalized ILIKE '%'||$2||'%')
			AND ($3='' OR p.active=($3='active'))
			AND ($4='' OR (p.country_code=$4 AND p.document_type=$5 AND `+documentMatch+`))
			AND ($7='' OR p.id=NULLIF($7,'')::uuid)
			AND (cardinality($8::text[])=0 OR EXISTS(
				SELECT 1 FROM third_party_classifications c WHERE c.organization_id=$1 AND c.third_party_id=p.id
				AND c.active AND c.type_id=ANY($8::text[]::uuid[])))
	), page AS MATERIALIZED (
		SELECT * FROM matched ORDER BY lower(name),id LIMIT $9 OFFSET $10
	), classes AS (
		SELECT c.third_party_id,jsonb_agg(`+typeJSON+` ORDER BY t.name,t.id) AS types,
			bool_or(t.code='PROVEEDOR') supplier,bool_or(t.code='DELIVERY') delivery
		FROM page p JOIN third_party_classifications c ON c.organization_id=p.organization_id AND c.third_party_id=p.id AND c.active
		JOIN third_party_types t ON t.organization_id=c.organization_id AND t.id=c.type_id
		GROUP BY c.third_party_id
	), delivery_profiles AS (
		SELECT d.third_party_id,bool_or(p.active AND enabled.organization_id IS NOT NULL) AS active
		FROM page t JOIN third_party_delivery_profiles d ON $13 AND d.organization_id=t.organization_id AND d.third_party_id=t.id
		JOIN delivery_partners p ON p.id=d.partner_id
		LEFT JOIN third_party_delivery_organizations enabled ON enabled.organization_id=d.organization_id
		GROUP BY d.third_party_id
	) SELECT jsonb_build_object(
		'items',coalesce((SELECT jsonb_agg(jsonb_build_object(
			'id',p.id,'name',p.name,'tradeName',p.trade_name,'country',coalesce(p.country_code,''),
			'documentType',coalesce(p.document_type,''),'documentNumber',coalesce(p.document_number,''),
			'email',CASE WHEN $11 THEN p.email END,'phone',CASE WHEN $11 THEN p.phone END,
			'version',p.version::text,'active',p.active,'needsReview',$11 AND p.migration_note<>'',
			'types',coalesce(c.types,'[]'::jsonb),
			'supplierId',s.id,'supplierStatus',CASE WHEN $12 THEN CASE WHEN s.id IS NOT NULL THEN CASE WHEN s.active AND p.active THEN 'active' ELSE 'inactive' END WHEN c.supplier THEN 'pending' END END,
			'deliveryStatus',CASE WHEN $13 THEN CASE WHEN d.third_party_id IS NOT NULL THEN CASE WHEN d.active AND p.active THEN 'active' ELSE 'inactive' END WHEN c.delivery THEN 'pending' END END
		) ORDER BY lower(p.name),p.id) FROM page p
		LEFT JOIN classes c ON c.third_party_id=p.id
		LEFT JOIN suppliers s ON $12 AND s.organization_id=p.organization_id AND s.third_party_id=p.id
		LEFT JOIN delivery_profiles d ON d.third_party_id=p.id),'[]'::jsonb),
		'total',(SELECT count(*) FROM matched),
		'types',coalesce((SELECT jsonb_agg(`+typeJSON+` ORDER BY t.name,t.id) FROM third_party_types t
			WHERE $14 AND t.organization_id=$1 AND (t.active OR $11)),'[]'::jsonb),
		'countries',coalesce((SELECT jsonb_agg(jsonb_build_object('code',c.code,'name',c.name,'documentType',CASE WHEN c.code='PE' THEN 'RUC' ELSE 'TAX_ID' END) ORDER BY c.name)
			FROM platform_countries c WHERE $14 AND $11 AND c.active),'[]'::jsonb),
		'defaultCountry',CASE WHEN $14 AND $11 THEN coalesce((`+localFiscalCountry+`$15),'') ELSE '' END
	)`, s.OrganizationID, q, f.Status, doc.Country, doc.Type, doc.Normalized, f.ID, f.Types, f.Size, (f.Page-1)*f.Size, f.Contacts, f.Suppliers, f.Delivery, f.IncludeOptions, s.LocationID).Scan(&raw)
	if err == nil {
		err = json.Unmarshal(raw, &out)
	}
	return out, storage(err)
}

func (r *Repository) Classifications(ctx context.Context, s scope) ([]domain.Classification, error) {
	rows, err := r.db(ctx).Query(ctx, `SELECT t.id::text,t.name,t.description,t.active,t.is_system,t.version::text,coalesce(c.count,0)
		FROM third_party_types t LEFT JOIN (
			SELECT type_id,count(*) AS count FROM third_party_classifications WHERE organization_id=$1 AND active GROUP BY type_id
		) c ON c.type_id=t.id WHERE t.organization_id=$1 ORDER BY t.name,t.id`, s.OrganizationID)
	if err != nil {
		return nil, storage(err)
	}
	defer rows.Close()
	out := []domain.Classification{}
	for rows.Next() {
		var item domain.Classification
		if err = rows.Scan(&item.ID, &item.Name, &item.Description, &item.Active, &item.System, &item.Version, &item.CompanyCount); err != nil {
			return nil, storage(err)
		}
		out = append(out, item)
	}
	return out, storage(rows.Err())
}

func (r *Repository) Save(ctx context.Context, s scope, id string, in domain.CompanyInput) (string, error) {
	query := `INSERT INTO third_parties(organization_id,country_code,document_type,document_number,document_normalized,name,trade_name,email,phone,created_by,updated_by)
		VALUES($1,NULLIF($2,''),NULLIF($3,''),NULLIF($4,''),NULLIF($5,''),$6,$7,$8,$9,$10,$10) RETURNING id::text`
	args := []any{s.OrganizationID, in.Country, in.Type, in.Number, in.Normalized, in.Name, in.TradeName, in.Email, in.Phone, s.UserID}
	if id != "" {
		query = `UPDATE third_parties SET country_code=NULLIF($2,''),document_type=NULLIF($3,''),document_number=NULLIF($4,''),
			document_normalized=NULLIF($5,''),name=$6,trade_name=$7,email=$8,phone=$9,updated_by=$10,updated_at=now(),
			version=nextval('async_signal_revision_seq'),migration_note=CASE WHEN $5<>'' THEN '' ELSE migration_note END
			WHERE organization_id=$1 AND id=$11 AND version::text=$12 RETURNING id::text`
		args = append(args, id, in.Version)
	}
	var saved string
	if err := r.db(ctx).QueryRow(ctx, query, args...).Scan(&saved); err != nil {
		return "", storage(err)
	}
	if in.TypeIDs != nil {
		if err := r.setTypes(ctx, s, saved, *in.TypeIDs); err != nil {
			return "", err
		}
	}
	return saved, nil
}

func (r *Repository) setTypes(ctx context.Context, s scope, id string, types []string) error {
	var eligible, active int
	var removesProfile bool
	err := r.db(ctx).QueryRow(ctx, `WITH chosen AS MATERIALIZED (
		SELECT t.id,t.active FROM third_party_types t WHERE t.organization_id=$1 AND t.id=ANY($3::text[]::uuid[])
			AND (t.active OR EXISTS(SELECT 1 FROM third_party_classifications c WHERE c.organization_id=$1 AND c.third_party_id=$2 AND c.type_id=t.id AND c.active))
		ORDER BY t.id FOR SHARE
	)
	SELECT count(*),count(*) FILTER(WHERE active),EXISTS(
		SELECT 1 FROM third_party_classifications c JOIN third_party_types t ON t.organization_id=c.organization_id AND t.id=c.type_id
		WHERE c.organization_id=$1 AND c.third_party_id=$2 AND c.active AND NOT(c.type_id=ANY($3::text[]::uuid[]))
			AND ((t.code='PROVEEDOR' AND EXISTS(SELECT 1 FROM suppliers s WHERE s.organization_id=$1 AND s.third_party_id=$2))
				OR (t.code='DELIVERY' AND EXISTS(SELECT 1 FROM third_party_delivery_profiles d WHERE d.organization_id=$1 AND d.third_party_id=$2)))
	) FROM chosen`, s.OrganizationID, id, types).Scan(&eligible, &active, &removesProfile)
	if err != nil {
		return storage(err)
	}
	if eligible != len(types) || active == 0 {
		return apperror.New(apperror.Invalid, "invalid_third_party_classification", "Selecciona al menos una clasificación activa. Revisa las clasificaciones que cambiaron.")
	}
	if removesProfile {
		return apperror.New(apperror.Conflict, "classification_used_by_profile", "La clasificación está vinculada a un perfil operativo.")
	}
	_, err = r.db(ctx).Exec(ctx, `WITH retired AS (
		UPDATE third_party_classifications SET active=false,updated_at=now(),updated_by=$4
		WHERE organization_id=$1 AND third_party_id=$2 AND active AND NOT(type_id=ANY($3::text[]::uuid[]))
	)
	INSERT INTO third_party_classifications(organization_id,third_party_id,type_id,updated_by)
	SELECT $1,$2,v.id,$4 FROM unnest($3::text[]::uuid[]) v(id)
	ON CONFLICT (organization_id,third_party_id,type_id) DO UPDATE SET active=true,updated_at=now(),updated_by=EXCLUDED.updated_by
	WHERE NOT third_party_classifications.active`, s.OrganizationID, id, types, s.UserID)
	return storage(err)
}

func (r *Repository) SetStatus(ctx context.Context, s scope, id string, in domain.StatusInput) error {
	tag, err := r.db(ctx).Exec(ctx, `UPDATE third_parties SET active=$3,updated_by=$4,updated_at=now(),version=nextval('async_signal_revision_seq')
		WHERE organization_id=$1 AND id=$2 AND version::text=$5`, s.OrganizationID, id, in.Active, s.UserID, in.Version)
	if err == nil && tag.RowsAffected() == 0 {
		err = pgx.ErrNoRows
	}
	return storage(err)
}

func (r *Repository) SaveClassification(ctx context.Context, s scope, id string, in domain.ClassificationInput) (domain.Classification, error) {
	var out domain.Classification
	// The code is opaque and immutable. Names are separately unique and editable.
	query := `INSERT INTO third_party_types(organization_id,name,description,active,created_by,updated_by,code)
		VALUES($1,$2,$3,$4,$5,$5,'CUSTOM_'||upper(replace(gen_random_uuid()::text,'-','')))
		RETURNING id::text,name,description,active,is_system,version::text,0`
	args := []any{s.OrganizationID, in.Name, in.Description, in.Active, s.UserID}
	if id != "" {
		query = `UPDATE third_party_types t SET name=$2,description=$3,active=$4,updated_by=$5,updated_at=now(),version=nextval('async_signal_revision_seq')
			WHERE t.organization_id=$1 AND t.id=$6 AND t.version::text=$7 AND NOT t.is_system
			RETURNING id::text,name,description,active,is_system,version::text,(SELECT count(*) FROM third_party_classifications c WHERE c.organization_id=$1 AND c.type_id=$6 AND c.active)`
		args = append(args, id, in.Version)
	}
	err := r.db(ctx).QueryRow(ctx, query, args...).Scan(&out.ID, &out.Name, &out.Description, &out.Active, &out.System, &out.Version, &out.CompanyCount)
	return out, storage(err)
}

func (r *Repository) ResolveLegacy(ctx context.Context, s scope, id string) (string, string, error) {
	var identity, version string
	err := r.db(ctx).QueryRow(ctx, `SELECT t.id::text,t.version::text FROM third_parties t
		WHERE t.organization_id=$1 AND (t.id=$2 OR t.id=(SELECT s.third_party_id FROM suppliers s WHERE s.organization_id=$1 AND s.id=$2)) FOR UPDATE`, s.OrganizationID, id).Scan(&identity, &version)
	return identity, version, storage(err)
}
