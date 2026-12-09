-- Attendance owns working time and validated obligations. Billing owns disbursements.
CREATE TABLE attendance_employees (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id),
 document text NOT NULL, user_id uuid REFERENCES users(id), data jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,document), UNIQUE(organization_id,user_id), UNIQUE(organization_id,id)
);
CREATE TABLE attendance_policies (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id),
 location_id uuid REFERENCES locations(id), effective_from date NOT NULL, data jsonb NOT NULL,
 created_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX attendance_policy_version_idx ON attendance_policies(organization_id,COALESCE(location_id,'00000000-0000-0000-0000-000000000000'::uuid),effective_from);
CREATE TABLE attendance_schedules (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id),
 location_id uuid NOT NULL REFERENCES locations(id), employee_id uuid NOT NULL, starts_on date NOT NULL, ends_on date NOT NULL,
 data jsonb NOT NULL, created_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organization_id,employee_id) REFERENCES attendance_employees(organization_id,id), CHECK(ends_on>=starts_on)
);
CREATE TABLE attendance_holidays (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id), country_code text NOT NULL, holiday_date date NOT NULL, name text NOT NULL,
 source text NOT NULL, UNIQUE(organization_id,country_code,holiday_date)
);
CREATE TABLE attendance_journeys (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id),
 location_id uuid NOT NULL REFERENCES locations(id), employee_id uuid NOT NULL, schedule_id uuid REFERENCES attendance_schedules(id),
 work_date date NOT NULL, starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL,
 kind text NOT NULL CHECK(kind IN ('ordinary','eventual')), cancelled boolean NOT NULL DEFAULT false,
 data jsonb NOT NULL, created_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organization_id,employee_id) REFERENCES attendance_employees(organization_id,id), UNIQUE(organization_id,id), CHECK(ends_at>starts_at)
);
CREATE INDEX attendance_journeys_local_date_idx ON attendance_journeys(organization_id,location_id,work_date);
CREATE INDEX attendance_journeys_employee_date_idx ON attendance_journeys(organization_id,employee_id,work_date);
CREATE TABLE attendance_payables (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id), location_id uuid NOT NULL REFERENCES locations(id),
 employee_id uuid NOT NULL, journey_id uuid REFERENCES attendance_journeys(id), kind text NOT NULL CHECK(kind IN ('habitual','eventual')),
 period_from date NOT NULL, period_to date NOT NULL, amount_minor bigint NOT NULL CHECK(amount_minor>0),
 data jsonb NOT NULL, needs_review boolean NOT NULL DEFAULT false, validated_by uuid NOT NULL REFERENCES users(id), validated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organization_id,employee_id) REFERENCES attendance_employees(organization_id,id), UNIQUE(organization_id,id),
 CHECK(period_to>=period_from), CHECK((kind='eventual')=(journey_id IS NOT NULL))
);
CREATE UNIQUE INDEX attendance_payable_journey_idx ON attendance_payables(journey_id) WHERE journey_id IS NOT NULL;
CREATE INDEX attendance_payables_local_idx ON attendance_payables(organization_id,location_id,period_from);
CREATE TABLE personnel_payment_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id), location_id uuid NOT NULL REFERENCES locations(id),
 payable_id uuid NOT NULL, amount_minor bigint NOT NULL CHECK(amount_minor>0), payment_method text NOT NULL,
 employee_name text NOT NULL, status text NOT NULL CHECK(status IN ('requested','approved','rejected','paid')), requested_by uuid NOT NULL REFERENCES users(id),
 decided_by uuid REFERENCES users(id), reason text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), decided_at timestamptz,
 FOREIGN KEY(organization_id,payable_id) REFERENCES attendance_payables(organization_id,id)
);
CREATE TABLE personnel_payments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id), location_id uuid NOT NULL REFERENCES locations(id),
 payable_id uuid NOT NULL, request_id uuid UNIQUE REFERENCES personnel_payment_requests(id), cash_shift_id uuid NOT NULL REFERENCES cash_shifts(id),
 expense_id uuid REFERENCES expenses(id), movement_id uuid REFERENCES cash_movements(id), amount_minor bigint NOT NULL CHECK(amount_minor>0),
 payment_method text NOT NULL, employee_name text NOT NULL, concept text NOT NULL, affects_cash boolean NOT NULL, paid_by uuid NOT NULL REFERENCES users(id), paid_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organization_id,payable_id) REFERENCES attendance_payables(organization_id,id)
);
CREATE INDEX personnel_payments_payable_idx ON personnel_payments(organization_id,payable_id);
CREATE TRIGGER attendance_employees_live AFTER INSERT OR UPDATE OR DELETE ON attendance_employees FOR EACH ROW EXECUTE FUNCTION notify_live_change('attendance','org');
CREATE TRIGGER attendance_policies_live AFTER INSERT OR UPDATE OR DELETE ON attendance_policies FOR EACH ROW EXECUTE FUNCTION notify_live_change('attendance','org');
CREATE TRIGGER attendance_holidays_live AFTER INSERT OR UPDATE OR DELETE ON attendance_holidays FOR EACH ROW EXECUTE FUNCTION notify_live_change('attendance','org');
CREATE TRIGGER attendance_journeys_live AFTER INSERT OR UPDATE OR DELETE ON attendance_journeys FOR EACH ROW EXECUTE FUNCTION notify_live_change('attendance','row');
CREATE TRIGGER attendance_payables_live AFTER INSERT OR UPDATE OR DELETE ON attendance_payables FOR EACH ROW EXECUTE FUNCTION notify_live_change('attendance','row');
CREATE TRIGGER personnel_payments_live AFTER INSERT OR UPDATE OR DELETE ON personnel_payments FOR EACH ROW EXECUTE FUNCTION notify_live_change('attendance','row');
CREATE TRIGGER personnel_requests_live AFTER INSERT OR UPDATE OR DELETE ON personnel_payment_requests FOR EACH ROW EXECUTE FUNCTION notify_live_change('attendance','row');
-- Grant new authority only to the reserved company administrator. Other roles opt in.
UPDATE roles SET permissions=permissions||ARRAY['attendance.self','attendance.read','attendance.manage','attendance.correct','attendance.validate','personnel.pay','personnel.approve']::text[] WHERE system_key='administrator';
UPDATE roles SET menu_access=array_append(menu_access,'personal') WHERE system_key='administrator' AND NOT ('personal'=ANY(menu_access));
ALTER TABLE staff_notices DROP CONSTRAINT staff_notices_kind_check;
ALTER TABLE staff_notices ADD CONSTRAINT staff_notices_kind_check CHECK(kind IN ('table_order','counter_order','delivery_order','pickup_order','order_ready','bill_requested','assistance_requested','stale_account','delivery_unassigned','delivery_pickup_delayed','pay_detected','reservation_no_show','personnel_approval'));
ALTER TABLE staff_notices DROP CONSTRAINT staff_notices_audience_check;
ALTER TABLE staff_notices ADD CONSTRAINT staff_notices_audience_check CHECK(audience IN ('service','cashier','all','personnel_approver'));
