UPDATE roles
SET permissions = ARRAY(
  SELECT p FROM unnest(permissions) AS p
  WHERE p NOT IN ('benefits.discount','benefits.courtesy')
)
WHERE system_key = 'cashier';

UPDATE roles
SET permissions = ARRAY(
  SELECT p FROM unnest(permissions) AS p
  WHERE p NOT IN ('benefits.discount','benefits.courtesy','benefits.authorize','benefits.void')
)
WHERE system_key = 'shift_supervisor';

UPDATE roles
SET permissions = ARRAY(
      SELECT p FROM unnest(permissions) AS p
      WHERE p NOT IN ('benefits.read','benefits.manage','benefits.associate','benefits.discount','benefits.courtesy','benefits.authorize','benefits.void','benefits.report')
    ),
    menu_access = array_remove(menu_access, 'beneficios')
WHERE system_key = 'location_manager';
