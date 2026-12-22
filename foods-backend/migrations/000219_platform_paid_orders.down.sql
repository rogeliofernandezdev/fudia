-- Con cobros registrados, la fila del sistema se conserva como un medio inactivo.
DELETE FROM payment_methods pm WHERE pm.system
  AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.organization_id=pm.organization_id AND p.method=pm.code);
UPDATE payment_methods SET active=false WHERE system;
ALTER TABLE payment_methods DROP CONSTRAINT payment_methods_system_check;
ALTER TABLE payment_methods DROP COLUMN system;
