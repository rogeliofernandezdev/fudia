DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM order_benefits WHERE cash_shift_id IS NOT NULL) OR EXISTS(SELECT 1 FROM expenses WHERE benefit_id IS NOT NULL) THEN
  RAISE EXCEPTION 'Cannot discard recorded benefit cash-shift attribution';
 END IF;
END $$;
DROP TRIGGER order_benefits_cash_live ON order_benefits;
ALTER TABLE expenses DROP CONSTRAINT expenses_payment_origin_check;
ALTER TABLE expenses ALTER COLUMN payment_method SET NOT NULL;
DROP INDEX expenses_benefit_uq;
ALTER TABLE expenses DROP CONSTRAINT expenses_benefit_fk;
ALTER TABLE expenses DROP COLUMN benefit_id;
ALTER TABLE order_benefits DROP CONSTRAINT order_benefits_scope_uq;
DROP INDEX order_benefits_cash_shift_idx;
ALTER TABLE order_benefits DROP CONSTRAINT order_benefits_cash_shift_fk;
ALTER TABLE order_benefits DROP COLUMN cash_shift_id;
