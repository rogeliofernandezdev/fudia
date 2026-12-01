-- Catálogo de motivos de ajuste de inventario y soporte para ajuste de costo (revalorización).
CREATE TABLE inventory_adjustment_reasons (
  code text PRIMARY KEY,
  movement_type text NOT NULL CHECK (movement_type IN ('entry','exit','cost_adjustment')),
  label text NOT NULL,
  requires_observation boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (code, movement_type)
);

CREATE INDEX inventory_adjustment_reasons_type_idx
  ON inventory_adjustment_reasons(movement_type, sort_order, code)
  WHERE active;

INSERT INTO inventory_adjustment_reasons (code, movement_type, label, requires_observation, sort_order) VALUES
  ('initial_stock',          'entry',           'Inventario inicial',             false, 10),
  ('surplus_adjustment',     'entry',           'Ajuste por sobrante',            false, 20),
  ('entry_correction',       'entry',           'Corrección de registro',         true,  30),
  ('other_entry',            'entry',           'Otro motivo de entrada',         true,  40),
  ('shortage_adjustment',    'exit',            'Ajuste por faltante',            false, 10),
  ('waste',                  'exit',            'Merma',                          false, 20),
  ('expiration',             'exit',            'Vencimiento',                    false, 30),
  ('exit_correction',        'exit',            'Corrección de registro',         true,  40),
  ('internal_consumption',   'exit',            'Consumo interno',                false, 50),
  ('other_exit',             'exit',            'Otro motivo de salida',          true,  60),
  ('cost_entry_error',       'cost_adjustment', 'Error de digitación de costo',   true,  10),
  ('initial_cost_correction','cost_adjustment', 'Corrección de costo inicial',    true,  20),
  ('inventory_revaluation',  'cost_adjustment', 'Revalorización de inventario',   true,  30);

ALTER TABLE inventory_adjustments
  ADD COLUMN cost_before numeric(14,4),
  ADD COLUMN cost_after numeric(14,4);

DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'inventory_adjustments'::regclass
      AND contype = 'c'
      AND (
        pg_get_constraintdef(oid) ILIKE '%movement_type%'
        OR pg_get_constraintdef(oid) ILIKE '%quantity%'
        OR pg_get_constraintdef(oid) ILIKE '%surplus_adjustment%'
      )
  LOOP
    EXECUTE format('ALTER TABLE inventory_adjustments DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE inventory_adjustments
  ADD CONSTRAINT inventory_adjustments_movement_type_check
    CHECK (movement_type IN ('entry','exit','cost_adjustment')),
  ADD CONSTRAINT inventory_adjustments_quantity_check
    CHECK (
      (movement_type = 'cost_adjustment' AND quantity = 0)
      OR (movement_type IN ('entry','exit') AND quantity > 0)
    ),
  ADD CONSTRAINT inventory_adjustments_reason_fkey
    FOREIGN KEY (reason, movement_type)
    REFERENCES inventory_adjustment_reasons(code, movement_type);

DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'stock_movements'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%quantity_delta%'
  LOOP
    EXECUTE format('ALTER TABLE stock_movements DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE stock_movements
  ADD CONSTRAINT stock_movements_quantity_delta_check
    CHECK (quantity_delta <> 0 OR movement_type = 'inventory_adjustment');
