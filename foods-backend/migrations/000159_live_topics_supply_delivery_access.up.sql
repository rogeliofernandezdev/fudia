-- Temas en vivo que faltaban (ver 000138): Kardex, compras, entregas fallidas,
-- tarifas de delivery y accesos. El aviso sigue sin datos: la pantalla vuelve a
-- leer por la API con sus permisos.
--
--   inventory → movimientos de Kardex y saldos (stock vigente) del local;
--   purchases → órdenes, recepciones y devoluciones del local; proveedores de
--               toda la empresa;
--   delivery  → entregas fallidas y tarifas por distancia del local (se suma a
--               los despachos de 000138);
--   access    → roles, asignaciones y módulos de la empresa. Avisa a todos sus
--               locales: cada sesión vuelve a leer su propio contexto.

CREATE TRIGGER stock_movements_live AFTER INSERT OR UPDATE OR DELETE ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION notify_live_change('inventory', 'row');
CREATE TRIGGER stock_balances_inventory_live AFTER INSERT OR UPDATE OR DELETE ON stock_balances
  FOR EACH ROW EXECUTE FUNCTION notify_live_change('inventory', 'row');

CREATE TRIGGER purchase_orders_live AFTER INSERT OR UPDATE OR DELETE ON purchase_orders
  FOR EACH ROW EXECUTE FUNCTION notify_live_change('purchases', 'row');
CREATE TRIGGER purchase_receipts_live AFTER INSERT OR UPDATE OR DELETE ON purchase_receipts
  FOR EACH ROW EXECUTE FUNCTION notify_live_change('purchases', 'row');
CREATE TRIGGER purchase_returns_live AFTER INSERT OR UPDATE OR DELETE ON purchase_returns
  FOR EACH ROW EXECUTE FUNCTION notify_live_change('purchases', 'row');
CREATE TRIGGER suppliers_live AFTER INSERT OR UPDATE OR DELETE ON suppliers
  FOR EACH ROW EXECUTE FUNCTION notify_live_change('purchases', 'org');

CREATE TRIGGER delivery_failed_deliveries_live AFTER INSERT OR UPDATE OR DELETE ON delivery_failed_deliveries
  FOR EACH ROW EXECUTE FUNCTION notify_live_change('delivery', 'row');
CREATE TRIGGER delivery_fee_tiers_live AFTER INSERT OR UPDATE OR DELETE ON delivery_fee_tiers
  FOR EACH ROW EXECUTE FUNCTION notify_live_change('delivery', 'row');

CREATE TRIGGER roles_live AFTER INSERT OR UPDATE OR DELETE ON roles
  FOR EACH ROW EXECUTE FUNCTION notify_live_change('access', 'org');
CREATE TRIGGER organization_modules_live AFTER INSERT OR UPDATE OR DELETE ON organization_modules
  FOR EACH ROW EXECUTE FUNCTION notify_live_change('access', 'org');

-- user_roles no tiene organization_id: la empresa sale del rol. Si el rol ya no
-- existe (borrado en cascada), su propio trigger ya avisó.
CREATE OR REPLACE FUNCTION notify_live_access_change() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  organization uuid;
BEGIN
  SELECT r.organization_id INTO organization FROM roles r
  WHERE r.id = CASE WHEN TG_OP = 'DELETE' THEN OLD.role_id ELSE NEW.role_id END;
  IF organization IS NOT NULL THEN
    PERFORM pg_notify('foods_live', organization::text || '::access');
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER user_roles_live AFTER INSERT OR UPDATE OR DELETE ON user_roles
  FOR EACH ROW EXECUTE FUNCTION notify_live_access_change();
