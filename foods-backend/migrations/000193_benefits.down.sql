DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM order_benefits) OR EXISTS(SELECT 1 FROM benefit_events) OR EXISTS(SELECT 1 FROM benefit_memberships) OR EXISTS(SELECT 1 FROM benefit_groups) THEN
  RAISE EXCEPTION 'Cannot discard benefit history';
 END IF;
END $$;
DROP TRIGGER benefited_order_items_guard ON order_items;
DROP FUNCTION protect_benefited_order_items();
ALTER TABLE orders DROP COLUMN courtesy_closed_at, DROP COLUMN courtesy_total, DROP COLUMN discount_total;
DROP TABLE benefit_events,order_benefit_items,order_benefits,benefit_reasons,benefit_memberships,benefit_groups;
UPDATE roles SET permissions=ARRAY(SELECT p FROM unnest(permissions) p WHERE p NOT LIKE 'benefits.%');
