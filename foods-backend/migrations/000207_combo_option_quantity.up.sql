ALTER TABLE menu_combo_options
  ADD COLUMN quantity integer NOT NULL DEFAULT 1 CHECK (quantity > 0);

ALTER TABLE order_item_combo_selections
  ADD COLUMN quantity integer NOT NULL DEFAULT 1 CHECK (quantity > 0);
