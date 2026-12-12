-- Sources previously refreshed on an interval now publish their real changes.
-- Device settings may show another authorized local, so their signals span the
-- company; every resulting DTO still revalidates the original API permission.
CREATE TRIGGER pay_devices_live AFTER INSERT OR UPDATE OR DELETE ON pay_devices
  FOR EACH ROW EXECUTE FUNCTION notify_live_change('pay', 'org');
CREATE TRIGGER pay_pairing_codes_live AFTER INSERT OR UPDATE OR DELETE ON pay_pairing_codes
  FOR EACH ROW EXECUTE FUNCTION notify_live_change('pay', 'org');
CREATE TRIGGER fiscal_documents_live AFTER INSERT OR UPDATE OR DELETE ON fiscal_documents
  FOR EACH ROW EXECUTE FUNCTION notify_live_change('payments', 'row');
CREATE TRIGGER product_images_live AFTER INSERT OR UPDATE OR DELETE ON product_images
  FOR EACH ROW EXECUTE FUNCTION notify_live_change('catalog', 'org');
CREATE TRIGGER organization_menu_images_live AFTER INSERT OR UPDATE OR DELETE ON organization_menu_images
  FOR EACH ROW EXECUTE FUNCTION notify_live_change('catalog', 'org');
CREATE TRIGGER organization_subscriptions_live AFTER INSERT OR UPDATE OR DELETE ON organization_subscriptions
  FOR EACH ROW EXECUTE FUNCTION notify_live_change('access', 'org');

CREATE FUNCTION notify_organization_profile_live() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM emit_live_change(NEW.id::text || '::access');
  RETURN NULL;
END;
$$;
CREATE TRIGGER organization_profile_live AFTER UPDATE ON organizations
  FOR EACH ROW EXECUTE FUNCTION notify_organization_profile_live();
