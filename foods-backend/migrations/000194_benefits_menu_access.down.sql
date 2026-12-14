UPDATE roles
SET menu_access = array_remove(menu_access, 'beneficios')
WHERE system_key = 'administrator';
