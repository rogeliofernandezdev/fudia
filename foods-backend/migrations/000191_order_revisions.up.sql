-- Aggregate revision travels with both HTTP results and Firestore DTOs. The
-- read-model envelope's revision cannot order a delayed mutation response.
ALTER TABLE orders ADD COLUMN revision bigint NOT NULL DEFAULT nextval('async_signal_revision_seq');
CREATE FUNCTION advance_order_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.revision := nextval('async_signal_revision_seq');
    RETURN NEW;
END $$;
CREATE TRIGGER orders_revision BEFORE UPDATE ON orders
FOR EACH ROW EXECUTE FUNCTION advance_order_revision();
