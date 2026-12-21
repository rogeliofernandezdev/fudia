CREATE FUNCTION enqueue_delivery_catalog_price(org uuid, product uuid, next_price numeric)
RETURNS void LANGUAGE sql AS $$
    WITH eligible_pub AS (
        SELECT p.id, cfg.price_step_cents
        FROM delivery_catalog_publications p
        JOIN delivery_catalog_connections c ON c.id=p.connection_id
        JOIN delivery_catalog_providers cfg ON cfg.code=c.provider
        JOIN third_parties t ON t.id=c.third_party_id AND t.organization_id=c.organization_id
        WHERE p.organization_id=org AND p.product_id=product AND p.status='published'
          AND c.active AND cfg.enabled AND cfg.config_revision=c.verified_provider_revision
          AND c.verification->>'level'='declared'
          AND (c.verification #> '{contract,operations}') ? 'catalog.price'
          AND t.active
          AND EXISTS (
            SELECT 1 FROM third_party_classifications a JOIN third_party_types k
              ON k.id=a.type_id AND k.organization_id=a.organization_id
            WHERE a.third_party_id=t.id AND a.organization_id=t.organization_id
              AND a.active AND k.code='DELIVERY' AND k.active
          )
    ),
    invalid_pub AS (
        UPDATE delivery_catalog_publications p
        SET desired_app_price=next_price,
            price_revision=nextval('async_signal_revision_seq'),
            price_state='failed',
            price_attempts=0,
            price_last_error='invalid_delivery_price_step',
            updated_at=now()
        FROM eligible_pub e
        WHERE p.id=e.id AND mod(round(next_price * 100)::bigint, e.price_step_cents) <> 0
        RETURNING p.id
    ),
    cleaned AS (
        DELETE FROM async_signals
        WHERE channel='delivery_price' AND scope IN (SELECT id::text FROM invalid_pub)
    ),
    changed AS (
        UPDATE delivery_catalog_publications p
        SET desired_app_price=next_price,
            price_revision=nextval('async_signal_revision_seq'),
            price_state='pending',
            price_attempts=0,
            price_last_error=NULL,
            updated_at=now()
        FROM eligible_pub e
        WHERE p.id=e.id AND mod(round(next_price * 100)::bigint, e.price_step_cents) = 0
          AND (p.app_price IS DISTINCT FROM next_price OR p.price_state IN ('pending','retrying','failed'))
        RETURNING p.id, p.price_revision
    )
    INSERT INTO async_signals(channel,scope,payload)
    SELECT 'delivery_price', id::text, jsonb_build_object('publicationId', id, 'version', price_revision::text)
    FROM changed
    ON CONFLICT (channel,scope) DO UPDATE
        SET payload=EXCLUDED.payload,
            revision=nextval('async_signal_revision_seq'),
            attempts=0,
            next_attempt_at=now(),
            updated_at=now();
$$;

CREATE FUNCTION wake_delivery_catalog_price() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.price IS DISTINCT FROM OLD.price THEN
        PERFORM enqueue_delivery_catalog_price(NEW.organization_id, NEW.id, NEW.price);
    END IF;
    RETURN NULL;
END $$;

CREATE TRIGGER delivery_price_from_product AFTER UPDATE OF price ON products
    FOR EACH ROW EXECUTE FUNCTION wake_delivery_catalog_price();

REVOKE EXECUTE ON FUNCTION enqueue_delivery_catalog_price(uuid,uuid,numeric) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION wake_delivery_catalog_price() FROM PUBLIC;
DO $$
DECLARE api_role text;
BEGIN
    FOREACH api_role IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
        IF EXISTS (SELECT FROM pg_roles WHERE rolname=api_role) THEN
            EXECUTE format('REVOKE EXECUTE ON FUNCTION enqueue_delivery_catalog_price(uuid,uuid,numeric) FROM %I', api_role);
            EXECUTE format('REVOKE EXECUTE ON FUNCTION wake_delivery_catalog_price() FROM %I', api_role);
        END IF;
    END LOOP;
END $$;
