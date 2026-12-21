ALTER TABLE delivery_catalog_connections ADD COLUMN stock_sync_enabled boolean NOT NULL DEFAULT false;

CREATE TABLE delivery_catalog_stock_state (
    publication_id uuid PRIMARY KEY REFERENCES delivery_catalog_publications(id) ON DELETE CASCADE,
    desired_revision bigint NOT NULL,
    acknowledged_revision bigint NOT NULL DEFAULT 0,
    state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','retrying','applied','superseded','failed')),
    attempts integer NOT NULL DEFAULT 0,
    last_error text,
    updated_at timestamptz NOT NULL DEFAULT now(),
    confirmed_at timestamptz
);

REVOKE ALL ON delivery_catalog_stock_state FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN
        REVOKE ALL ON delivery_catalog_stock_state FROM anon;
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='authenticated') THEN
        REVOKE ALL ON delivery_catalog_stock_state FROM authenticated;
    END IF;
END $$;

CREATE FUNCTION enqueue_delivery_catalog_stock(org uuid, loc uuid, products uuid[], link uuid)
RETURNS void LANGUAGE sql AS $$
    WITH changed AS (
        INSERT INTO delivery_catalog_stock_state AS stock(publication_id,desired_revision)
        SELECT pub.id,nextval('async_signal_revision_seq')
        FROM delivery_catalog_publications pub
        JOIN delivery_catalog_connections c ON c.id=pub.connection_id
        JOIN delivery_catalog_providers cfg ON cfg.code=c.provider
        JOIN third_parties t ON t.id=c.third_party_id AND t.organization_id=c.organization_id
        WHERE pub.organization_id=org AND (loc IS NULL OR pub.location_id=loc)
          AND (products IS NULL OR pub.product_id=ANY(products)) AND (link IS NULL OR c.id=link)
          AND pub.status='published' AND c.active AND c.stock_sync_enabled AND t.active
          AND cfg.enabled AND cfg.config_revision=c.verified_provider_revision
          AND c.verification->>'level'='declared'
          AND (c.verification #> '{contract,operations}') ? 'inventory.availability'
          AND EXISTS (
            SELECT 1 FROM third_party_classifications a JOIN third_party_types k
              ON k.id=a.type_id AND k.organization_id=a.organization_id
            WHERE a.third_party_id=t.id AND a.organization_id=t.organization_id
              AND a.active AND k.code='DELIVERY' AND k.active
          )
        ORDER BY pub.id
        ON CONFLICT (publication_id) DO UPDATE
            SET desired_revision=nextval('async_signal_revision_seq'), state='pending', attempts=0,
                last_error=NULL, updated_at=now()
        RETURNING publication_id,desired_revision
    )
    INSERT INTO async_signals(channel,scope,payload)
    SELECT 'delivery_stock',publication_id::text,
           jsonb_build_object('publicationId', publication_id,'version',desired_revision::text)
    FROM changed
    ON CONFLICT (channel,scope) DO UPDATE
        SET payload=EXCLUDED.payload,revision=nextval('async_signal_revision_seq'),
            attempts=0,next_attempt_at=now(),updated_at=now();
$$;

CREATE FUNCTION wake_delivery_catalog_stock() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    org uuid;
    loc uuid;
    item uuid;
    affected uuid[];
BEGIN
    IF TG_TABLE_NAME='stock_balances' THEN
        IF TG_OP='DELETE' THEN
            org:=OLD.organization_id; loc:=OLD.location_id; item:=OLD.inventory_item_id;
        ELSE
            org:=NEW.organization_id; loc:=NEW.location_id; item:=NEW.inventory_item_id;
        END IF;
        SELECT array_agg(product_id) INTO affected FROM (
            SELECT product_id FROM inventory_items WHERE id=item AND organization_id=org AND product_id IS NOT NULL
            UNION
            SELECT rec.product_id FROM product_recipe_items ri
            JOIN product_recipes rec ON rec.id=ri.recipe_id AND rec.organization_id=ri.organization_id
            WHERE ri.inventory_item_id=item AND ri.organization_id=org AND rec.active
        ) linked;
        IF cardinality(affected)>0 THEN
            PERFORM enqueue_delivery_catalog_stock(org,loc,affected,NULL);
        END IF;
    ELSIF TG_TABLE_NAME IN ('product_availability','kitchen_batches') THEN
        IF TG_OP='DELETE' THEN
            PERFORM enqueue_delivery_catalog_stock(OLD.organization_id,OLD.location_id,ARRAY[OLD.product_id],NULL);
        ELSE
            PERFORM enqueue_delivery_catalog_stock(NEW.organization_id,NEW.location_id,ARRAY[NEW.product_id],NULL);
        END IF;
    ELSIF TG_TABLE_NAME='products' THEN
        PERFORM enqueue_delivery_catalog_stock(NEW.organization_id,NULL,ARRAY[NEW.id],NULL);
    ELSIF TG_TABLE_NAME='delivery_catalog_publications' THEN
        IF NEW.status='published' AND OLD.status IS DISTINCT FROM NEW.status THEN
            PERFORM enqueue_delivery_catalog_stock(NEW.organization_id,NEW.location_id,ARRAY[NEW.product_id],NEW.connection_id);
        END IF;
    ELSE
        IF NEW.active AND NEW.stock_sync_enabled AND NOT (OLD.active AND OLD.stock_sync_enabled) THEN
            PERFORM enqueue_delivery_catalog_stock(NEW.organization_id,NEW.location_id,NULL,NEW.id);
        END IF;
    END IF;
    RETURN NULL;
END $$;

CREATE TRIGGER delivery_stock_from_balance AFTER INSERT OR UPDATE OF quantity OR DELETE ON stock_balances
    FOR EACH ROW EXECUTE FUNCTION wake_delivery_catalog_stock();
CREATE TRIGGER delivery_stock_from_availability AFTER INSERT OR UPDATE OF sold_quantity,portion_quantity,manual_status OR DELETE ON product_availability
    FOR EACH ROW EXECUTE FUNCTION wake_delivery_catalog_stock();
CREATE TRIGGER delivery_stock_from_batches AFTER INSERT OR UPDATE OF prepared_portions,sold_portions,waste_portions,staff_portions,carried_over_portions,status OR DELETE ON kitchen_batches
    FOR EACH ROW EXECUTE FUNCTION wake_delivery_catalog_stock();
CREATE TRIGGER delivery_stock_from_product AFTER UPDATE OF active,quantity_control,available_from,available_until,available_days,available_until_time ON products
    FOR EACH ROW EXECUTE FUNCTION wake_delivery_catalog_stock();
CREATE TRIGGER delivery_stock_from_publication AFTER UPDATE OF status ON delivery_catalog_publications
    FOR EACH ROW EXECUTE FUNCTION wake_delivery_catalog_stock();
CREATE TRIGGER delivery_stock_from_connection AFTER UPDATE OF active,stock_sync_enabled ON delivery_catalog_connections
    FOR EACH ROW EXECUTE FUNCTION wake_delivery_catalog_stock();

REVOKE EXECUTE ON FUNCTION enqueue_delivery_catalog_stock(uuid,uuid,uuid[],uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION wake_delivery_catalog_stock() FROM PUBLIC;
DO $$
DECLARE api_role text;
BEGIN
    FOREACH api_role IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
        IF EXISTS (SELECT FROM pg_roles WHERE rolname=api_role) THEN
            EXECUTE format('REVOKE ALL ON delivery_catalog_stock_state FROM %I', api_role);
            EXECUTE format('REVOKE EXECUTE ON FUNCTION enqueue_delivery_catalog_stock(uuid,uuid,uuid[],uuid) FROM %I', api_role);
            EXECUTE format('REVOKE EXECUTE ON FUNCTION wake_delivery_catalog_stock() FROM %I', api_role);
        END IF;
    END LOOP;
END $$;
