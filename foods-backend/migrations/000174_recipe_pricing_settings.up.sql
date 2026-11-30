ALTER TABLE organizations
  ADD COLUMN recipe_food_cost_percent numeric(5,2) NOT NULL DEFAULT 35.00
  CHECK (recipe_food_cost_percent > 0 AND recipe_food_cost_percent <= 100);
