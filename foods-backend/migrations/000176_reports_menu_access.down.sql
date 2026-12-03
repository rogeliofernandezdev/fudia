UPDATE roles
SET menu_access = array_remove(menu_access, 'informes')
WHERE 'informes' = ANY(menu_access);
