DROP INDEX IF EXISTS stock_movements_source_event_idx;
ALTER TABLE stock_movements DROP COLUMN IF EXISTS source_line;
