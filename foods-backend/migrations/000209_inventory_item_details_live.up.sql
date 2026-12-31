CREATE TRIGGER inventory_items_live AFTER INSERT OR UPDATE OR DELETE ON inventory_items
  FOR EACH ROW EXECUTE FUNCTION notify_live_change('inventory','org');

CREATE TRIGGER inventory_location_settings_live AFTER INSERT OR UPDATE OR DELETE ON inventory_location_settings
  FOR EACH ROW EXECUTE FUNCTION notify_live_change('inventory','row');
