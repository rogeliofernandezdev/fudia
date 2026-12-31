-- Revierte solo los permisos agregados por la migración en roles sin ediciones posteriores.
UPDATE roles r
SET permissions = array_remove(r.permissions, 'purchases.manage'), updated_at = now()
FROM migration_210_warehouse_purchase_roles b
WHERE r.id = b.role_id AND r.updated_at = b.migrated_at;

DROP TABLE migration_210_warehouse_purchase_roles;
