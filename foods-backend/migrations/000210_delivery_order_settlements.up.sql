CREATE TABLE delivery_order_settlements (
    external_order_id uuid PRIMARY KEY REFERENCES delivery_external_orders(id) ON DELETE RESTRICT,
    currency char(3) NOT NULL,
    confirmed_minor bigint NOT NULL CHECK (confirmed_minor BETWEEN 0 AND 999999999999),
    adjustment_minor bigint NOT NULL DEFAULT 0 CHECK (adjustment_minor BETWEEN -999999999999 AND 999999999999),
    reference text NOT NULL CHECK (length(trim(reference)) BETWEEN 1 AND 120),
    recorded_by uuid NOT NULL REFERENCES users(id),
    confirmed_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON delivery_order_settlements FROM PUBLIC;
DO $$
DECLARE api_role text;
BEGIN
    FOREACH api_role IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
        IF EXISTS (SELECT FROM pg_roles WHERE rolname=api_role) THEN
            EXECUTE format('REVOKE ALL ON delivery_order_settlements FROM %I',api_role);
        END IF;
    END LOOP;
END $$;
