ALTER TABLE order_benefits ADD COLUMN cash_shift_pending boolean NOT NULL DEFAULT false;
ALTER TABLE order_benefits ADD CONSTRAINT order_benefits_pending_cash_shift_check
 CHECK (NOT cash_shift_pending OR cash_shift_id IS NULL);
