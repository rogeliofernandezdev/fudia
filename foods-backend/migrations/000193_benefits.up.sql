ALTER TABLE payment_items ALTER COLUMN unit_price TYPE numeric(22,10);
ALTER TABLE attendance_employees ALTER COLUMN document DROP NOT NULL;
CREATE TABLE benefit_groups (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id),
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 180), description text NOT NULL DEFAULT '',
 percentage numeric(5,2) NOT NULL CHECK(percentage BETWEEN 0 AND 100), active boolean NOT NULL DEFAULT true,
 revision bigint NOT NULL DEFAULT nextval('async_signal_revision_seq'),
 created_by uuid NOT NULL REFERENCES users(id), updated_by uuid NOT NULL REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,organization_id)
);
CREATE UNIQUE INDEX benefit_groups_name_idx ON benefit_groups(organization_id,lower(trim(name)));
CREATE TABLE benefit_memberships (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id),
 group_id uuid NOT NULL, employee_id uuid, supplier_id uuid, customer_id uuid,
 active boolean NOT NULL DEFAULT true, updated_by uuid NOT NULL REFERENCES users(id), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(num_nonnulls(employee_id,supplier_id,customer_id)=1),
 FOREIGN KEY(group_id,organization_id) REFERENCES benefit_groups(id,organization_id),
 FOREIGN KEY(employee_id,organization_id) REFERENCES attendance_employees(id,organization_id),
 FOREIGN KEY(supplier_id,organization_id) REFERENCES suppliers(id,organization_id),
 FOREIGN KEY(customer_id,organization_id) REFERENCES customers(id,organization_id),
 UNIQUE(id,organization_id), UNIQUE(organization_id,employee_id), UNIQUE(organization_id,supplier_id), UNIQUE(organization_id,customer_id)
);
CREATE INDEX benefit_memberships_group_idx ON benefit_memberships(organization_id,group_id);
CREATE TABLE benefit_reasons (id text PRIMARY KEY, name text NOT NULL, active boolean NOT NULL DEFAULT true);
INSERT INTO benefit_reasons(id,name) VALUES
 ('commercial','Atención comercial'),('delay','Compensación por demora'),('complaint','Reclamo del cliente'),
 ('promotion','Promoción autorizada'),('management','Invitación de gerencia'),('other','Otro');
CREATE TABLE order_benefits (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, location_id uuid NOT NULL, order_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('discount','courtesy')), membership_id uuid, group_id uuid,
 group_name text NOT NULL DEFAULT '', beneficiary_name text NOT NULL DEFAULT '', percentage numeric(5,2) NOT NULL CHECK(percentage BETWEEN 0 AND 100),
 amount numeric(12,2) NOT NULL CHECK(amount>=0), reason_id text REFERENCES benefit_reasons(id), reason text NOT NULL DEFAULT '', notes text NOT NULL DEFAULT '',
 credential_verified boolean NOT NULL DEFAULT false,
 created_by uuid NOT NULL REFERENCES users(id), authorized_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
 voided_by uuid REFERENCES users(id), voided_at timestamptz, void_reason text NOT NULL DEFAULT '',
 FOREIGN KEY(order_id,organization_id) REFERENCES orders(id,organization_id),
 FOREIGN KEY(location_id,organization_id) REFERENCES locations(id,organization_id),
 FOREIGN KEY(membership_id,organization_id) REFERENCES benefit_memberships(id,organization_id),
 FOREIGN KEY(group_id,organization_id) REFERENCES benefit_groups(id,organization_id),
 CHECK(kind<>'discount' OR (membership_id IS NOT NULL AND group_id IS NOT NULL)),
 CHECK(kind<>'courtesy' OR (reason_id IS NOT NULL AND authorized_by IS NOT NULL)),
 UNIQUE(id,order_id,organization_id)
);
CREATE INDEX order_benefits_order_idx ON order_benefits(organization_id,location_id,order_id);
CREATE INDEX order_benefits_report_idx ON order_benefits(organization_id,location_id,created_at);
CREATE TABLE order_benefit_items (
 benefit_id uuid NOT NULL, order_id uuid NOT NULL, organization_id uuid NOT NULL, order_item_id uuid NOT NULL,
 name text NOT NULL, qty numeric(10,2) NOT NULL CHECK(qty>0), unit_price numeric(12,2) NOT NULL CHECK(unit_price>=0),
 amount numeric(12,2) NOT NULL CHECK(amount>=0), cost numeric(20,6) CHECK(cost>=0),
 PRIMARY KEY(benefit_id,order_item_id),
 FOREIGN KEY(benefit_id,order_id,organization_id) REFERENCES order_benefits(id,order_id,organization_id),
 FOREIGN KEY(order_item_id,order_id,organization_id) REFERENCES order_items(id,order_id,organization_id)
);
CREATE TABLE benefit_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id),
 location_id uuid NOT NULL, entity_id uuid NOT NULL, action text NOT NULL,
 before_data jsonb, after_data jsonb NOT NULL, created_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(location_id,organization_id) REFERENCES locations(id,organization_id)
);
CREATE INDEX benefit_events_entity_idx ON benefit_events(organization_id,entity_id,created_at);
ALTER TABLE orders ADD COLUMN discount_total numeric(12,2) NOT NULL DEFAULT 0 CHECK(discount_total>=0),
 ADD COLUMN courtesy_total numeric(12,2) NOT NULL DEFAULT 0 CHECK(courtesy_total>=0),
 ADD COLUMN courtesy_closed_at timestamptz;
-- A benefit never changes kitchen quantities. Edits must first void the benefit;
-- this guard also covers rounds from QR/Concierge and future order writers.
CREATE FUNCTION protect_benefited_order_items() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target_order uuid; target_org uuid;
BEGIN
 IF TG_OP='DELETE' THEN target_order:=OLD.order_id;target_org:=OLD.organization_id;
 ELSE target_order:=NEW.order_id;target_org:=NEW.organization_id; END IF;
 PERFORM 1 FROM orders WHERE id=target_order AND organization_id=target_org FOR UPDATE;
 IF EXISTS(SELECT 1 FROM order_benefits WHERE order_id=target_order AND organization_id=target_org AND voided_at IS NULL) THEN
  RAISE EXCEPTION 'Anula los beneficios antes de cambiar los productos del pedido.' USING ERRCODE='23514',CONSTRAINT='benefited_order_items_locked';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
CREATE TRIGGER benefited_order_items_guard BEFORE INSERT OR UPDATE OR DELETE ON order_items FOR EACH ROW EXECUTE FUNCTION protect_benefited_order_items();
CREATE TRIGGER benefit_groups_live AFTER INSERT OR UPDATE ON benefit_groups FOR EACH ROW EXECUTE FUNCTION notify_live_change('catalog','org');
CREATE TRIGGER benefit_memberships_live AFTER INSERT OR UPDATE ON benefit_memberships FOR EACH ROW EXECUTE FUNCTION notify_live_change('catalog','org');
-- No cashier receives financial authority implicitly. Administrators can assign
-- the separate actions to the cashier role through the existing role editor.
UPDATE roles
SET permissions=permissions||ARRAY['benefits.read','benefits.manage','benefits.associate','benefits.discount','benefits.courtesy','benefits.authorize','benefits.void','benefits.report']::text[],
    menu_access=CASE WHEN 'beneficios' = ANY(menu_access) THEN menu_access ELSE menu_access||ARRAY['beneficios']::text[] END
WHERE system_key='administrator';
