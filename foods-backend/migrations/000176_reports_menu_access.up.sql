UPDATE roles
SET menu_access = array_append(menu_access, 'informes')
WHERE 'dashboard' = ANY(menu_access)
  AND NOT ('informes' = ANY(menu_access));
