CREATE TABLE delivery_catalog_connections (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id),
    location_id uuid NOT NULL,
    third_party_id uuid NOT NULL,
    provider text NOT NULL,
    external_connection_id uuid NOT NULL,
    business_name text NOT NULL,
    connected_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (location_id, provider),
    UNIQUE (provider, external_connection_id),
    UNIQUE (id, organization_id, location_id),
    FOREIGN KEY (location_id, organization_id) REFERENCES locations(id, organization_id),
    FOREIGN KEY (third_party_id, organization_id) REFERENCES third_parties(id, organization_id)
);

CREATE TABLE delivery_catalog_publications (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    connection_id uuid NOT NULL,
    organization_id uuid NOT NULL,
    location_id uuid NOT NULL,
    product_id uuid NOT NULL,
    name text NOT NULL,
    description text NOT NULL DEFAULT '',
    app_price numeric(12,2) NOT NULL CHECK (app_price >= 0 AND mod(app_price * 10, 1) = 0),
    is_available boolean NOT NULL,
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'registered', 'published', 'failed')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (connection_id, organization_id, location_id) REFERENCES delivery_catalog_connections(id, organization_id, location_id),
    FOREIGN KEY (product_id, organization_id) REFERENCES products(id, organization_id),
    UNIQUE (connection_id, product_id)
);
CREATE INDEX delivery_catalog_publications_scope_idx ON delivery_catalog_publications(organization_id, location_id, product_id);

CREATE FUNCTION signal_delivery_catalog_publication() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.status = 'pending' THEN
        INSERT INTO async_signals(channel, scope, payload)
        VALUES ('delivery_catalog', NEW.id::text, jsonb_build_object('publicationId', NEW.id))
        ON CONFLICT (channel, scope) DO UPDATE SET revision=nextval('async_signal_revision_seq'), updated_at=now();
    ELSE
        DELETE FROM async_signals WHERE channel='delivery_catalog' AND scope=NEW.id::text;
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER delivery_catalog_publication_task AFTER INSERT OR UPDATE OF status ON delivery_catalog_publications
    FOR EACH ROW EXECUTE FUNCTION signal_delivery_catalog_publication();
CREATE TRIGGER delivery_catalog_status_live AFTER INSERT OR UPDATE OF status ON delivery_catalog_publications
    FOR EACH ROW EXECUTE FUNCTION notify_live_change('catalog', 'row');
CREATE TRIGGER delivery_catalog_connection_live AFTER INSERT ON delivery_catalog_connections
    FOR EACH ROW EXECUTE FUNCTION notify_live_change('catalog', 'row');
