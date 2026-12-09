UPDATE roles SET permissions=array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(array_remove(permissions,'attendance.self'),'attendance.read'),'attendance.manage'),'attendance.correct'),'attendance.validate'),'personnel.pay'),'personnel.approve');
DROP TABLE personnel_payments,personnel_payment_requests,attendance_payables,attendance_journeys,attendance_holidays,attendance_schedules,attendance_policies,attendance_employees;
DELETE FROM staff_notices WHERE kind='personnel_approval';
ALTER TABLE staff_notices DROP CONSTRAINT staff_notices_kind_check;
ALTER TABLE staff_notices ADD CONSTRAINT staff_notices_kind_check CHECK(kind IN ('table_order','counter_order','delivery_order','pickup_order','order_ready','bill_requested','assistance_requested','stale_account','delivery_unassigned','delivery_pickup_delayed','pay_detected','reservation_no_show'));
ALTER TABLE staff_notices DROP CONSTRAINT staff_notices_audience_check;
ALTER TABLE staff_notices ADD CONSTRAINT staff_notices_audience_check CHECK(audience IN ('service','cashier','all'));
