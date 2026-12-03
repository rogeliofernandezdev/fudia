UPDATE roles
SET menu_access = array_remove(menu_access, 'preparaciones')
WHERE 'preparaciones' = ANY(menu_access);

DROP TABLE IF EXISTS kitchen_batch_allocations;
DROP TABLE IF EXISTS kitchen_batches;

ALTER TABLE stock_movements
  DROP CONSTRAINT IF EXISTS stock_movements_movement_type_check,
  ADD CONSTRAINT stock_movements_movement_type_check
    CHECK (movement_type IN (
      'entry','sale','sale_reversal','sale_adjustment','inventory_adjustment',
      'supplier_return','receipt_correction','transfer_out','transfer_in',
      'recipe_consumption','recipe_reversal'
    ));

ALTER TABLE stock_movements
  DROP CONSTRAINT IF EXISTS stock_movements_source_type_check,
  ADD CONSTRAINT stock_movements_source_type_check
    CHECK (source_type IN (
      'inventory_entry','order','inventory_adjustment','purchase_receipt',
      'purchase_return','inventory_transfer'
    ));

ALTER TABLE product_recipes
  DROP COLUMN IF EXISTS consumption_mode;
