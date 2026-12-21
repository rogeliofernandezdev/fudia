ALTER TABLE delivery_catalog_connections
    ADD COLUMN order_token_digest bytea CHECK (order_token_digest IS NULL OR length(order_token_digest)=32);

CREATE UNIQUE INDEX delivery_order_token_unique ON delivery_catalog_connections(order_token_digest) WHERE order_token_digest IS NOT NULL;

CREATE TABLE delivery_external_orders (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    connection_id uuid NOT NULL,
    organization_id uuid NOT NULL,
    location_id uuid NOT NULL,
    external_order_id text NOT NULL,
    payload jsonb NOT NULL,
    payload_digest bytea NOT NULL CHECK(length(payload_digest)=32),
    status text NOT NULL DEFAULT 'received' CHECK (status IN ('received','accepted','rejected','cancelled')),
    order_id uuid REFERENCES orders(id),
    decision_reason text,
    received_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (connection_id,organization_id,location_id) REFERENCES delivery_catalog_connections(id,organization_id,location_id),
    UNIQUE (connection_id,external_order_id),
    UNIQUE (order_id),
    CHECK ((status='accepted')=(order_id IS NOT NULL))
);

CREATE INDEX delivery_external_orders_local_idx ON delivery_external_orders(organization_id,location_id,received_at DESC);
CREATE TRIGGER delivery_external_orders_live AFTER INSERT OR UPDATE OF status ON delivery_external_orders
    FOR EACH ROW EXECUTE FUNCTION notify_live_change('orders','row');

REVOKE ALL ON delivery_external_orders FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN
        REVOKE ALL ON delivery_external_orders FROM anon;
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname='authenticated') THEN
        REVOKE ALL ON delivery_external_orders FROM authenticated;
    END IF;
END $$;
