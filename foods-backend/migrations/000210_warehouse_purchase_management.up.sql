CREATE TABLE migration_210_warehouse_purchase_roles (
  role_id uuid PRIMARY KEY REFERENCES roles(id) ON DELETE CASCADE,
  migrated_at timestamptz NOT NULL
);

-- Completa el acceso de los almaceneros que ya operan Compras.
WITH updated AS (
  UPDATE roles
  SET permissions = array_append(permissions, 'purchases.manage'), updated_at = now()
  WHERE system_key = 'warehouse'
    AND 'compras' = ANY(menu_access)
    AND permissions @> ARRAY['purchases.read','purchases.receive']::text[]
    AND NOT ('purchases.manage' = ANY(permissions))
  RETURNING id, updated_at
)
INSERT INTO migration_210_warehouse_purchase_roles(role_id, migrated_at)
SELECT id, updated_at FROM updated;
