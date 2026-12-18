-- Habilita Beneficios en Punto de venta para Cajero (descuentos de grupos
-- existentes y cortesías supervisadas), Supervisor de turno (incluye
-- autorización y anulación) y Gerente de local (gestión completa en su local).
UPDATE roles
SET permissions = permissions || ARRAY(
  SELECT p
  FROM unnest(ARRAY['benefits.discount','benefits.courtesy']::text[]) AS p
  WHERE NOT (p = ANY(permissions))
)
WHERE system_key = 'cashier';

UPDATE roles
SET permissions = permissions || ARRAY(
  SELECT p
  FROM unnest(ARRAY['benefits.discount','benefits.courtesy','benefits.authorize','benefits.void']::text[]) AS p
  WHERE NOT (p = ANY(permissions))
)
WHERE system_key = 'shift_supervisor';

UPDATE roles
SET permissions = permissions || ARRAY(
      SELECT p
      FROM unnest(ARRAY['benefits.read','benefits.manage','benefits.associate','benefits.discount','benefits.courtesy','benefits.authorize','benefits.void','benefits.report']::text[]) AS p
      WHERE NOT (p = ANY(permissions))
    ),
    menu_access = CASE
      WHEN 'beneficios' = ANY(menu_access) THEN menu_access
      ELSE menu_access || ARRAY['beneficios']::text[]
    END
WHERE system_key = 'location_manager';
