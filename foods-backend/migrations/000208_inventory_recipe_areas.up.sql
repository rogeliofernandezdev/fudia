CREATE INDEX product_recipe_items_inventory_item_idx
  ON product_recipe_items(organization_id,inventory_item_id);

-- Recipe saves update the parent in the same transaction as ingredient changes.
CREATE TRIGGER product_recipes_inventory_live AFTER INSERT OR UPDATE OR DELETE ON product_recipes
  FOR EACH ROW EXECUTE FUNCTION notify_live_change('inventory','org');
