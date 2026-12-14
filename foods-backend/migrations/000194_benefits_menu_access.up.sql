UPDATE roles
SET menu_access = menu_access || ARRAY['beneficios']::text[]
WHERE system_key = 'administrator'
  AND NOT ('beneficios' = ANY(menu_access));
