package postgres

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/jackc/pgx/v5"
)

// CandidatePageRows resolves the authorized connections, filters products and
// selects the page before joining its publication states. The extra product
// determines whether another page exists without counting the entire catalogue.
func (r *Repository) CandidatePageRows(ctx context.Context, s requestscope.Scope, filter domain.CandidateFilter, pageSize int) ([]domain.CandidateProductRow, bool, error) {
	pattern := "%" + strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(filter.Search) + "%"
	var authorized int
	var hasMore bool
	var raw []byte
	err := r.db.QueryRow(ctx, `WITH links AS MATERIALIZED (
 SELECT c.id,dp.name AS provider_name,dp.price_step_cents
 FROM delivery_catalog_connections c
 JOIN third_parties t ON t.id=c.third_party_id AND t.organization_id=c.organization_id
 JOIN delivery_catalog_providers dp ON dp.code=c.provider AND dp.enabled
 WHERE c.organization_id=$1 AND c.location_id=$2 AND c.active
   AND c.id=ANY($3::text[]::uuid[]) AND `+eligible+`
 ), matches AS MATERIALIZED (
 SELECT p.id,p.name,p.description,p.price,c.name AS category_name,c.sort_order
 FROM products p
 LEFT JOIN menu_categories c ON c.id=p.category_id AND c.organization_id=p.organization_id AND c.active
 WHERE p.organization_id=$1 AND p.active
   AND (SELECT count(*) FROM links)=cardinality($3::text[])
   AND (p.name ILIKE $4 OR COALESCE(c.name,'') ILIKE $4)
   AND ($5='' OR ($5='uncategorized' AND c.id IS NULL) OR c.id::text=$5)
   AND ($6='all' OR ($6='published' AND EXISTS (
     SELECT 1 FROM delivery_catalog_publications pub JOIN links l ON l.id=pub.connection_id
     WHERE pub.organization_id=$1 AND pub.location_id=$2 AND pub.product_id=p.id
       AND pub.status IN ('registered','published')
   )) OR ($6='unpublished'
     AND NOT EXISTS(SELECT 1 FROM menu_combos mc WHERE mc.product_id=p.id AND mc.organization_id=p.organization_id)
     AND NOT EXISTS(SELECT 1 FROM product_modifier_groups pmg WHERE pmg.product_id=p.id AND pmg.organization_id=p.organization_id)
     AND char_length(regexp_replace(p.name,'^[[:space:]]+|[[:space:]]+$','','g')) BETWEEN 1 AND 120
     AND char_length(p.description)<=500 AND EXISTS (
       SELECT 1 FROM links l
       LEFT JOIN delivery_catalog_publications pub ON pub.connection_id=l.id AND pub.product_id=p.id
         AND pub.organization_id=$1 AND pub.location_id=$2
       WHERE COALESCE(pub.status,'') IN ('','failed')
     )
   ))
 ORDER BY c.sort_order NULLS LAST,c.name NULLS LAST,p.name,p.id
 LIMIT ($7::int+1) OFFSET $8
 ), page AS (
 SELECT * FROM matches ORDER BY sort_order NULLS LAST,category_name NULLS LAST,name,id LIMIT $7
 ), page_states AS (
 SELECT p.id,jsonb_agg(jsonb_build_object('ConnectionID',l.id::text,'ProviderName',l.provider_name,
   'PriceStepCents',l.price_step_cents,'Status',COALESCE(pub.status,''),
   'PublicationID',COALESCE(pub.id::text,''),'AppPrice',COALESCE(pub.app_price::text,''),
   'PendingAppPrice',COALESCE(pub.desired_app_price::text,''),'PriceSyncStatus',COALESCE(pub.price_state,'')) ORDER BY l.id) AS destinations
 FROM page p CROSS JOIN links l
 LEFT JOIN delivery_catalog_publications pub ON pub.connection_id=l.id AND pub.product_id=p.id
   AND pub.organization_id=$1 AND pub.location_id=$2
 GROUP BY p.id
 )
 SELECT (SELECT count(*) FROM links),(SELECT count(*)>$7 FROM matches),
 COALESCE(jsonb_agg(jsonb_build_object('ProductID',p.id::text,'Name',p.name,'Description',p.description,
   'Price',p.price::text,'CategoryName',COALESCE(p.category_name,''),
   'IsCombo',EXISTS(SELECT 1 FROM menu_combos mc WHERE mc.product_id=p.id AND mc.organization_id=$1),
   'HasModifiers',EXISTS(SELECT 1 FROM product_modifier_groups pmg WHERE pmg.product_id=p.id AND pmg.organization_id=$1),
   'Destinations',st.destinations) ORDER BY p.sort_order NULLS LAST,p.category_name NULLS LAST,p.name,p.id),'[]'::jsonb)
 FROM page p JOIN page_states st ON st.id=p.id`,
		s.OrganizationID, s.LocationID, filter.ConnectionIDs, pattern, filter.CategoryID, filter.Status, pageSize, (filter.Page-1)*pageSize).Scan(&authorized, &hasMore, &raw)
	if err != nil {
		return nil, false, err
	}
	if authorized != len(filter.ConnectionIDs) {
		return nil, false, domain.ErrNotFound
	}
	var items []domain.CandidateProductRow
	err = json.Unmarshal(raw, &items)
	return items, hasMore, err
}

func (r *Repository) PutPublications(ctx context.Context, s requestscope.Scope, connectionID string, items []domain.Publication) ([]domain.Publication, error) {
	if len(items) == 0 {
		return []domain.Publication{}, nil
	}
	productIDs := make([]string, len(items))
	names := make([]string, len(items))
	descriptions := make([]string, len(items))
	prices := make([]string, len(items))
	available := make([]bool, len(items))
	for i, item := range items {
		productIDs[i] = item.ProductID
		names[i] = item.Name
		descriptions[i] = item.Description
		prices[i] = item.AppPrice
		available[i] = item.IsAvailable
	}
	// Use separate statements in a single batch. A SELECT against the target
	// table of a data-modifying CTE sees the original statement snapshot, which
	// omits newly inserted publications and returns stale statuses on retries.
	batch := &pgx.Batch{}
	batch.Queue(`INSERT INTO delivery_catalog_publications AS p
  (connection_id,organization_id,location_id,product_id,name,description,app_price,is_available)
 SELECT $3::uuid,$1::uuid,$2::uuid,i.product_id,i.name,i.description,i.app_price,i.is_available
 FROM unnest($4::text[]::uuid[],$5::text[],$6::text[],$7::text[]::numeric[],$8::boolean[]) AS i(product_id,name,description,app_price,is_available)
 ON CONFLICT (connection_id,product_id) DO UPDATE
  SET name=EXCLUDED.name,description=EXCLUDED.description,app_price=EXCLUDED.app_price,
      is_available=EXCLUDED.is_available,status='pending',updated_at=now()
 WHERE p.status IN ('pending','failed')`, s.OrganizationID, s.LocationID, connectionID, productIDs, names, descriptions, prices, available)
	batch.Queue(`SELECT `+publicationFields+` FROM delivery_catalog_publications p
 JOIN delivery_catalog_connections c ON c.id=p.connection_id
 WHERE p.connection_id=$3::uuid AND p.organization_id=$1::uuid AND p.location_id=$2::uuid
   AND p.product_id=ANY($4::text[]::uuid[])`, s.OrganizationID, s.LocationID, connectionID, productIDs)
	results := r.db.SendBatch(ctx, batch)
	defer results.Close()
	if _, err := results.Exec(); err != nil {
		return nil, err
	}
	rows, err := results.Query()
	if err != nil {
		return nil, err
	}
	publications, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (domain.Publication, error) { return readPublication(row) })
	if err != nil {
		return nil, err
	}
	return publications, results.Close()
}
