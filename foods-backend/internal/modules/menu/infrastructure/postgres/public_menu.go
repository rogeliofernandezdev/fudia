package postgres

import (
	"github.com/foods-platform/foods-backend/internal/platform/database"
	"context"
	"github.com/foods-platform/foods-backend/internal/modules/menu/domain"
	"time"
)

// PublicMenu busca por palabras (ver domain.SearchTerms): un producto entra si
// alguna aparece en su nombre, descripción o categoría, comparadas en minúsculas
// y sin tildes, y los que coinciden con más palabras van primero. Sin términos
// devuelve la carta completa.
func (r *Catalog) PublicMenu(ctx context.Context, s scope, terms []string, productID string, day time.Time) ([]domain.PublicMenuSnapshot, error) {
	rows, err := r.db(ctx).Query(ctx, `
		SELECT p.id::text,p.name,p.description,p.price::text,c.name,p.image_url,p.quantity_control,
		       pa.portion_quantity,COALESCE(pa.sold_quantity,0),COALESCE(pa.manual_status,'available'),
		       (p.available_from IS NULL OR now() >= p.available_from)
		       AND (p.available_until IS NULL OR now() <= p.available_until)
		       AND (p.available_days IS NULL OR extract(dow FROM now() AT TIME ZONE l.timezone)::integer = ANY(p.available_days))
		       AND (p.available_until_time IS NULL OR (now() AT TIME ZONE l.timezone)::time <= p.available_until_time),
		       EXISTS(SELECT 1 FROM menu_combos mc WHERE mc.product_id=p.id AND mc.organization_id=p.organization_id),
		       EXISTS(SELECT 1 FROM product_modifier_groups pmg WHERE pmg.product_id=p.id AND pmg.organization_id=p.organization_id),
		       COALESCE(sb.quantity,0)::float8,COALESCE(ii.minimum_stock,0)::float8,p.featured
		FROM products p
		JOIN locations l ON l.id=$2 AND l.organization_id=p.organization_id AND l.active
		LEFT JOIN menu_categories c ON c.id=p.category_id AND c.organization_id=p.organization_id AND c.active
		LEFT JOIN product_availability pa
		  ON pa.organization_id=p.organization_id AND pa.location_id=$2
		 AND pa.product_id=p.id AND pa.business_date=$3
		LEFT JOIN inventory_items ii
		  ON ii.organization_id=p.organization_id AND ii.product_id=p.id AND ii.active
		LEFT JOIN stock_balances sb
		  ON sb.organization_id=p.organization_id AND sb.location_id=$2 AND sb.inventory_item_id=ii.id
		CROSS JOIN LATERAL (
		  SELECT lower(translate(p.name||' '||p.description||' '||COALESCE(c.name,''),
		         'áéíóúüñàèìòùÁÉÍÓÚÜÑÀÈÌÒÙ','aeiouunaeiouaeiouunaeiou')) AS words
		) haystack
		CROSS JOIN LATERAL (
		  SELECT count(*) AS hits FROM unnest($4::text[]) term
		  WHERE haystack.words LIKE '%'||term||'%'
		) term_hits
		WHERE p.organization_id=$1 AND p.active
		  AND (cardinality($4::text[])=0 OR term_hits.hits>0)
		  AND ($5::uuid IS NULL OR p.id=$5::uuid)
		ORDER BY term_hits.hits DESC,p.featured DESC,c.sort_order NULLS LAST,c.name NULLS LAST,p.name
		LIMIT 30
	`, s.OrganizationID, s.LocationID, day.Format("2006-01-02"), terms, database.UUIDArg(productID))
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := []domain.PublicMenuSnapshot{}
	for rows.Next() {
		var item domain.PublicMenuItem
		var quantityControl, manualStatus string
		var portionQuantity *int
		var soldQuantity int
		var scheduleAvailable, isCombo bool
		var inventoryQuantity, minimumStock float64
		if err := rows.Scan(
			&item.ProductID, &item.Name, &item.Description, &item.Price, &item.CategoryName, &item.ImageURL,
			&quantityControl, &portionQuantity, &soldQuantity, &manualStatus, &scheduleAvailable, &isCombo,
			&item.HasModifiers, &inventoryQuantity, &minimumStock, &item.Recommended,
		); err != nil {
			return nil, err
		}
		item.IsCombo = isCombo
		items = append(items, domain.PublicMenuSnapshot{Item: item, Availability: domain.AvailabilitySnapshot{Item: domain.AvailabilityItem{ProductID: item.ProductID, QuantityControl: quantityControl, PortionQuantity: portionQuantity, SoldQuantity: soldQuantity}, ManualStatus: manualStatus, ScheduleAvailable: scheduleAvailable, IsCombo: isCombo, InventoryQuantity: inventoryQuantity, MinimumStock: minimumStock}})
	}
	return items, rows.Err()
}
func (r *Catalog) PublicMenuByIDs(ctx context.Context, s scope, productIDs []string, day time.Time) ([]domain.PublicMenuSnapshot, error) {
	if len(productIDs) == 0 {
		return []domain.PublicMenuSnapshot{}, nil
	}
	rows, err := r.db(ctx).Query(ctx, `
		SELECT p.id::text,p.name,p.description,p.price::text,c.name,p.image_url,p.quantity_control,
		       pa.portion_quantity,COALESCE(pa.sold_quantity,0),COALESCE(pa.manual_status,'available'),
		       (p.available_from IS NULL OR now() >= p.available_from)
		       AND (p.available_until IS NULL OR now() <= p.available_until)
		       AND (p.available_days IS NULL OR extract(dow FROM now() AT TIME ZONE l.timezone)::integer = ANY(p.available_days))
		       AND (p.available_until_time IS NULL OR (now() AT TIME ZONE l.timezone)::time <= p.available_until_time),
		       EXISTS(SELECT 1 FROM menu_combos mc WHERE mc.product_id=p.id AND mc.organization_id=p.organization_id),
		       EXISTS(SELECT 1 FROM product_modifier_groups pmg WHERE pmg.product_id=p.id AND pmg.organization_id=p.organization_id),
		       COALESCE(sb.quantity,0)::float8,COALESCE(ii.minimum_stock,0)::float8,p.featured
		FROM products p
		JOIN locations l ON l.id=$2 AND l.organization_id=p.organization_id AND l.active
		LEFT JOIN menu_categories c ON c.id=p.category_id AND c.organization_id=p.organization_id AND c.active
		LEFT JOIN product_availability pa
		  ON pa.organization_id=p.organization_id AND pa.location_id=$2
		 AND pa.product_id=p.id AND pa.business_date=$3
		LEFT JOIN inventory_items ii
		  ON ii.organization_id=p.organization_id AND ii.product_id=p.id AND ii.active
		LEFT JOIN stock_balances sb
		  ON sb.organization_id=p.organization_id AND sb.location_id=$2 AND sb.inventory_item_id=ii.id
		WHERE p.organization_id=$1 AND p.active AND p.id=ANY($4::text[]::uuid[])
		ORDER BY c.sort_order NULLS LAST,c.name NULLS LAST,p.name
	`, s.OrganizationID, s.LocationID, day.Format("2006-01-02"), productIDs)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := []domain.PublicMenuSnapshot{}
	for rows.Next() {
		var item domain.PublicMenuItem
		var quantityControl, manualStatus string
		var portionQuantity *int
		var soldQuantity int
		var scheduleAvailable, isCombo bool
		var inventoryQuantity, minimumStock float64
		if err := rows.Scan(
			&item.ProductID, &item.Name, &item.Description, &item.Price, &item.CategoryName, &item.ImageURL,
			&quantityControl, &portionQuantity, &soldQuantity, &manualStatus, &scheduleAvailable, &isCombo,
			&item.HasModifiers, &inventoryQuantity, &minimumStock, &item.Recommended,
		); err != nil {
			return nil, err
		}
		item.IsCombo = isCombo
		items = append(items, domain.PublicMenuSnapshot{Item: item, Availability: domain.AvailabilitySnapshot{Item: domain.AvailabilityItem{ProductID: item.ProductID, QuantityControl: quantityControl, PortionQuantity: portionQuantity, SoldQuantity: soldQuantity}, ManualStatus: manualStatus, ScheduleAvailable: scheduleAvailable, IsCombo: isCombo, InventoryQuantity: inventoryQuantity, MinimumStock: minimumStock}})
	}
	return items, rows.Err()
}
func (r *Catalog) PublicCombo(ctx context.Context, s scope, id string, day time.Time) (domain.PublicComboDetail, bool, error) {
	var out domain.PublicComboDetail
	var available bool
	err := r.db(ctx).QueryRow(ctx, `
		SELECT p.name,p.description,p.price::text,p.image_url,
		       p.active
		       AND (p.available_from IS NULL OR now() >= p.available_from)
		       AND (p.available_until IS NULL OR now() <= p.available_until)
		       AND (p.available_days IS NULL OR extract(dow FROM now() AT TIME ZONE l.timezone)::integer = ANY(p.available_days))
		       AND (p.available_until_time IS NULL OR (now() AT TIME ZONE l.timezone)::time <= p.available_until_time)
		       AND COALESCE(pa.manual_status,'available') <> 'sold_out'
		FROM products p
		JOIN menu_combos mc ON mc.product_id=p.id AND mc.organization_id=p.organization_id
		JOIN locations l ON l.id=$3 AND l.organization_id=p.organization_id AND l.active
		LEFT JOIN product_availability pa
		  ON pa.organization_id=p.organization_id AND pa.location_id=l.id
		 AND pa.product_id=p.id AND pa.business_date=$4
		WHERE p.id=$1::uuid AND p.organization_id=$2
	`, database.UUIDArg(id), s.OrganizationID, s.LocationID, day.Format("2006-01-02")).
		Scan(&out.Name, &out.Description, &out.Price, &out.ImageURL, &available)
	return out, available, menuError(err)
}
func (r *Catalog) PublicComboGroups(ctx context.Context, s scope, id string, day time.Time, recipesEnabled bool) ([]domain.PublicComboGroup, error) {
	groupRows, err := r.db(ctx).Query(ctx, `
		SELECT id::text,name,required,min_selections,max_selections
		FROM menu_combo_groups
		WHERE combo_product_id=$1::uuid AND organization_id=$2
		ORDER BY sort_order,id
	`, database.UUIDArg(id), s.OrganizationID)
	if err != nil {
		return nil, err
	}
	groups := []domain.PublicComboGroup{}
	index := map[string]int{}
	groupIDs := []string{}
	for groupRows.Next() {
		var group domain.PublicComboGroup
		if err := groupRows.Scan(
			&group.ID, &group.Name, &group.Required, &group.MinSelections, &group.MaxSelections,
		); err != nil {
			groupRows.Close()
			return nil, err
		}
		group.Options = []domain.PublicComboOption{}
		index[group.ID] = len(groups)
		groupIDs = append(groupIDs, group.ID)
		groups = append(groups, group)
	}
	groupRows.Close()
	if err := groupRows.Err(); err != nil {
		return nil, err
	}
	if len(groups) == 0 {
		return groups, nil
	}

	// Las opciones de todos los grupos en una consulta (antes, una por grupo en
	// cada turno de Concierge que muestra el menú).
	rows, err := r.db(ctx).Query(ctx, `
			SELECT o.group_id::text,o.option_product_id::text,p.name,o.surcharge::text,
			       p.active
			       AND (p.available_from IS NULL OR now() >= p.available_from)
			       AND (p.available_until IS NULL OR now() <= p.available_until)
			       AND (p.available_days IS NULL OR extract(dow FROM now() AT TIME ZONE l.timezone)::integer = ANY(p.available_days))
			       AND (p.available_until_time IS NULL OR (now() AT TIME ZONE l.timezone)::time <= p.available_until_time)
			       AND COALESCE(pa.manual_status,'available') <> 'sold_out'
			       AND (
			         p.quantity_control='none'
			         OR (p.quantity_control='portions' AND pa.portion_quantity IS NOT NULL
			             AND COALESCE(pa.sold_quantity,0) < pa.portion_quantity)
			         OR (p.quantity_control='inventory' AND COALESCE((
			           SELECT sb.quantity
			           FROM inventory_items ii
			           JOIN stock_balances sb
			             ON sb.organization_id=ii.organization_id
			            AND sb.inventory_item_id=ii.id AND sb.location_id=l.id
			           WHERE ii.organization_id=p.organization_id AND ii.product_id=p.id AND ii.active
			         ),0) > 0)
			       )
			       AND (
			         NOT $6 OR NOT EXISTS (
			           SELECT 1
			           FROM product_recipes pr
			           JOIN product_recipe_items ri ON ri.recipe_id=pr.id AND ri.organization_id=pr.organization_id
			           LEFT JOIN stock_balances rsb
			             ON rsb.organization_id=ri.organization_id AND rsb.location_id=l.id AND rsb.inventory_item_id=ri.inventory_item_id
			           WHERE pr.organization_id=p.organization_id AND pr.product_id=p.id AND pr.active
			             AND COALESCE(rsb.quantity,0) + 0.000000001 < (ri.quantity / pr.yield_quantity) / NULLIF(1 - ri.waste_percent / 100, 0)
			         )
			       )
			       AND (
			         o.default_quota IS NULL OR
			         COALESCE((
			           SELECT sum(oi.qty)
			           FROM order_item_combo_selections sel
			           JOIN order_items oi ON oi.id=sel.order_item_id AND oi.organization_id=sel.organization_id
			           JOIN orders ord ON ord.id=oi.order_id AND ord.organization_id=oi.organization_id
			           WHERE sel.organization_id=o.organization_id
			             AND oi.product_id=$5::uuid
			             AND lower(sel.group_name)=lower(g.name)
			             AND sel.option_product_id=o.option_product_id
			             AND ord.location_id=l.id
			             AND ord.status<>'cancelado'
			             AND ord.created_at >= ($4::date::timestamp AT TIME ZONE l.timezone)
			             AND ord.created_at < (($4::date + 1)::timestamp AT TIME ZONE l.timezone)
			         ),0) < o.default_quota
			       )
			FROM menu_combo_options o
			JOIN menu_combo_groups g ON g.id=o.group_id AND g.organization_id=o.organization_id
			JOIN products p ON p.id=o.option_product_id AND p.organization_id=o.organization_id
			JOIN locations l ON l.id=$3 AND l.organization_id=o.organization_id AND l.active
			LEFT JOIN product_availability pa
			  ON pa.organization_id=p.organization_id AND pa.location_id=l.id
			 AND pa.product_id=p.id AND pa.business_date=$4
			WHERE o.group_id=ANY($1::uuid[]) AND o.organization_id=$2
			ORDER BY o.group_id,o.sort_order,o.id
		`, groupIDs, s.OrganizationID, s.LocationID, day.Format("2006-01-02"), database.UUIDArg(id), recipesEnabled)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var groupID string
		var option domain.PublicComboOption
		if err := rows.Scan(&groupID, &option.ProductID, &option.Name, &option.Surcharge, &option.Available); err != nil {
			return nil, err
		}
		if i, ok := index[groupID]; ok {
			groups[i].Options = append(groups[i].Options, option)
		}
	}
	return groups, rows.Err()
}
func (r *Catalog) PublicModifierProduct(ctx context.Context, s scope, productID string) (bool, bool, error) {
	var exists bool
	var isCombo bool
	err := r.db(ctx).QueryRow(ctx, `
		SELECT EXISTS(
		         SELECT 1 FROM products
		         WHERE id=$1 AND organization_id=$2 AND active
		       ),
		       EXISTS(
		         SELECT 1 FROM menu_combos
		         WHERE product_id=$1 AND organization_id=$2
		       )
	`, productID, s.OrganizationID).Scan(&exists, &isCombo)
	return exists, isCombo, menuError(err)
}
