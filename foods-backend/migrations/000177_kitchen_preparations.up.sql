ALTER TABLE product_recipes
  ADD COLUMN IF NOT EXISTS consumption_mode text NOT NULL DEFAULT 'on_sale'
  CHECK (consumption_mode IN ('on_sale', 'batch'));

CREATE TABLE IF NOT EXISTS kitchen_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  location_id uuid NOT NULL,
  product_id uuid NOT NULL,
  recipe_id uuid NOT NULL,
  business_date date NOT NULL,
  prepared_portions integer NOT NULL CHECK (prepared_portions > 0),
  sold_portions integer NOT NULL DEFAULT 0 CHECK (sold_portions >= 0),
  waste_portions integer NOT NULL DEFAULT 0 CHECK (waste_portions >= 0),
  staff_portions integer NOT NULL DEFAULT 0 CHECK (staff_portions >= 0),
  carried_over_portions integer NOT NULL DEFAULT 0 CHECK (carried_over_portions >= 0),
  remaining_portions integer GENERATED ALWAYS AS (
    prepared_portions - sold_portions - waste_portions - staff_portions - carried_over_portions
  ) STORED CHECK (remaining_portions >= 0),
  total_cost numeric(14,4) NOT NULL DEFAULT 0 CHECK (total_cost >= 0),
  unit_cost numeric(14,4) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'voided')),
  source_batch_id uuid,
  note text NOT NULL DEFAULT '',
  close_note text NOT NULL DEFAULT '',
  created_by uuid NOT NULL REFERENCES users(id),
  closed_by uuid REFERENCES users(id),
  voided_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  voided_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, organization_id, location_id),
  FOREIGN KEY (location_id, organization_id) REFERENCES locations(id, organization_id),
  FOREIGN KEY (product_id, organization_id) REFERENCES products(id, organization_id),
  FOREIGN KEY (recipe_id, organization_id) REFERENCES product_recipes(id, organization_id),
  FOREIGN KEY (source_batch_id, organization_id, location_id) REFERENCES kitchen_batches(id, organization_id, location_id)
);

CREATE INDEX IF NOT EXISTS kitchen_batches_fifo_idx
  ON kitchen_batches(organization_id, location_id, product_id, status, business_date, created_at, id);

CREATE INDEX IF NOT EXISTS kitchen_batches_scope_date_idx
  ON kitchen_batches(organization_id, location_id, business_date DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS kitchen_batch_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  location_id uuid NOT NULL,
  order_id uuid NOT NULL,
  product_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  quantity integer NOT NULL CHECK (quantity <> 0),
  unit_cost numeric(14,4) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (batch_id, organization_id, location_id) REFERENCES kitchen_batches(id, organization_id, location_id),
  FOREIGN KEY (order_id, organization_id) REFERENCES orders(id, organization_id),
  FOREIGN KEY (product_id, organization_id) REFERENCES products(id, organization_id)
);

CREATE INDEX IF NOT EXISTS kitchen_batch_allocations_order_idx
  ON kitchen_batch_allocations(organization_id, location_id, order_id, product_id);

CREATE INDEX IF NOT EXISTS kitchen_batch_allocations_batch_idx
  ON kitchen_batch_allocations(organization_id, location_id, batch_id);

ALTER TABLE stock_movements
  DROP CONSTRAINT IF EXISTS stock_movements_movement_type_check,
  ADD CONSTRAINT stock_movements_movement_type_check
    CHECK (movement_type IN (
      'entry','sale','sale_reversal','sale_adjustment','inventory_adjustment',
      'supplier_return','receipt_correction','transfer_out','transfer_in',
      'recipe_consumption','recipe_reversal','production','production_reversal'
    ));

ALTER TABLE stock_movements
  DROP CONSTRAINT IF EXISTS stock_movements_source_type_check,
  ADD CONSTRAINT stock_movements_source_type_check
    CHECK (source_type IN (
      'inventory_entry','order','inventory_adjustment','purchase_receipt',
      'purchase_return','inventory_transfer','kitchen_batch'
    ));

UPDATE roles
SET menu_access = array_append(menu_access, 'preparaciones')
WHERE 'recetas' = ANY(menu_access)
  AND NOT ('preparaciones' = ANY(menu_access));
