DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM inventory_adjustments
    WHERE movement_type = 'cost_adjustment'
       OR reason NOT IN ('surplus_adjustment','shortage_adjustment','waste','expiration','other_exit')
    LIMIT 1
  ) THEN
    RAISE EXCEPTION 'cannot revert 000175: inventory_adjustments contains cost adjustments or new reason codes';
  END IF;
END $$;

ALTER TABLE stock_movements
  DROP CONSTRAINT IF EXISTS stock_movements_quantity_delta_check,
  ADD CONSTRAINT stock_movements_quantity_delta_check
    CHECK (quantity_delta <> 0);

ALTER TABLE inventory_adjustments
  DROP CONSTRAINT IF EXISTS inventory_adjustments_reason_fkey,
  DROP CONSTRAINT IF EXISTS inventory_adjustments_quantity_check,
  DROP CONSTRAINT IF EXISTS inventory_adjustments_movement_type_check,
  DROP COLUMN IF EXISTS cost_after,
  DROP COLUMN IF EXISTS cost_before,
  ADD CONSTRAINT inventory_adjustments_movement_type_check
    CHECK (movement_type IN ('entry','exit')),
  ADD CONSTRAINT inventory_adjustments_quantity_check
    CHECK (quantity > 0),
  ADD CONSTRAINT inventory_adjustments_check
    CHECK (
      (movement_type='entry' AND reason='surplus_adjustment')
      OR
      (movement_type='exit' AND reason IN ('shortage_adjustment','waste','expiration','other_exit'))
    );

DROP INDEX IF EXISTS inventory_adjustment_reasons_type_idx;
DROP TABLE IF EXISTS inventory_adjustment_reasons;
