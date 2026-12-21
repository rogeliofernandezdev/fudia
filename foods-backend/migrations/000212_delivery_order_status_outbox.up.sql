CREATE TABLE delivery_order_status_state (
    receipt_id uuid PRIMARY KEY REFERENCES delivery_external_orders(id) ON DELETE CASCADE,
    desired_revision bigint NOT NULL,
    acknowledged_revision bigint NOT NULL DEFAULT 0,
    state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','retrying','applied','superseded','failed')),
    attempts integer NOT NULL DEFAULT 0,
    last_error text,
    updated_at timestamptz NOT NULL DEFAULT now(),
    confirmed_at timestamptz
);

CREATE FUNCTION enqueue_delivery_order_status(receipt uuid, link uuid) RETURNS void LANGUAGE sql AS $$
    WITH changed AS (
        INSERT INTO delivery_order_status_state AS st(receipt_id,desired_revision)
        SELECT e.id,nextval('async_signal_revision_seq') FROM delivery_external_orders e
        JOIN delivery_catalog_connections c ON c.id=e.connection_id
        JOIN delivery_catalog_providers cfg ON cfg.code=c.provider
        JOIN third_parties t ON t.id=c.third_party_id AND t.organization_id=c.organization_id
        WHERE (receipt IS NULL OR e.id=receipt) AND (link IS NULL OR c.id=link)
          AND e.status<>'received' AND c.active AND t.active AND cfg.enabled
          AND cfg.config_revision=c.verified_provider_revision AND c.verification->>'level'='declared'
          AND (c.verification #> '{contract,operations}') ? 'orders.status'
          AND EXISTS (
            SELECT 1 FROM third_party_classifications a JOIN third_party_types k
              ON k.id=a.type_id AND k.organization_id=a.organization_id
            WHERE a.third_party_id=t.id AND a.organization_id=t.organization_id
              AND a.active AND k.code='DELIVERY' AND k.active
          )
        ORDER BY e.id
        ON CONFLICT(receipt_id) DO UPDATE SET desired_revision=nextval('async_signal_revision_seq'),
            attempts=0,state='pending',last_error=NULL,updated_at=now()
        RETURNING receipt_id,desired_revision
    )
    INSERT INTO async_signals(channel,scope,payload)
      SELECT 'delivery_order_status',receipt_id::text,jsonb_build_object('receiptId',receipt_id,'version',desired_revision::text)
      FROM changed
    ON CONFLICT(channel,scope) DO UPDATE SET payload=EXCLUDED.payload,
      revision=nextval('async_signal_revision_seq'),attempts=0,next_attempt_at=now(),updated_at=now();
$$;

CREATE FUNCTION wake_delivery_order_status() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE receipt uuid;
BEGIN
  IF TG_TABLE_NAME='orders' THEN
    IF OLD.status IS DISTINCT FROM NEW.status OR OLD.completed_at IS DISTINCT FROM NEW.completed_at THEN
      SELECT id INTO receipt FROM delivery_external_orders WHERE order_id=NEW.id;
      IF receipt IS NOT NULL THEN PERFORM enqueue_delivery_order_status(receipt,NULL); END IF;
    END IF;
  ELSIF TG_TABLE_NAME='delivery_external_orders' THEN
    IF OLD.status IS DISTINCT FROM NEW.status OR OLD.decision_reason IS DISTINCT FROM NEW.decision_reason THEN
      PERFORM enqueue_delivery_order_status(NEW.id,NULL);
    END IF;
  ELSE
    IF NEW.active AND NOT OLD.active THEN PERFORM enqueue_delivery_order_status(NULL,NEW.id); END IF;
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER delivery_order_status_from_order AFTER UPDATE OF status,completed_at ON orders
  FOR EACH ROW EXECUTE FUNCTION wake_delivery_order_status();
CREATE TRIGGER delivery_order_status_from_receipt AFTER UPDATE OF status,decision_reason ON delivery_external_orders
  FOR EACH ROW EXECUTE FUNCTION wake_delivery_order_status();
CREATE TRIGGER delivery_order_status_from_connection AFTER UPDATE OF active ON delivery_catalog_connections
  FOR EACH ROW EXECUTE FUNCTION wake_delivery_order_status();

REVOKE ALL ON delivery_order_status_state FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION enqueue_delivery_order_status(uuid,uuid), wake_delivery_order_status() FROM PUBLIC;
DO $$
DECLARE api_role text;
BEGIN
    FOREACH api_role IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
        IF EXISTS (SELECT FROM pg_roles WHERE rolname=api_role) THEN
            EXECUTE format('REVOKE ALL ON delivery_order_status_state FROM %I',api_role);
            EXECUTE format('REVOKE EXECUTE ON FUNCTION enqueue_delivery_order_status(uuid,uuid), wake_delivery_order_status() FROM %I',api_role);
        END IF;
    END LOOP;
END $$;
