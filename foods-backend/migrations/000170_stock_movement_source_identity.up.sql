-- Identidad del evento que produce cada movimiento de Kárdex. Un mismo evento
-- de origen aplicado dos veces deja un solo movimiento:
--   (empresa, tipo de origen, documento, línea del evento, artículo, tipo de movimiento)
-- source_line:
--   - inventory_entry, inventory_adjustment: '' (el documento tiene una sola línea);
--   - inventory_transfer: '' (un artículo aparece una vez por transferencia; salida
--     y entrada se distinguen por el tipo de movimiento);
--   - purchase_receipt: línea de la orden de compra recibida (cada recepción
--     parcial es otro documento);
--   - purchase_return: línea de la recepción devuelta;
--   - order: 'tx:<id de transacción>' — cada alta, ronda, edición o cancelación
--     del pedido es su propia transacción bajo el bloqueo del pedido, así que
--     consumo → reversa, varias rondas y reconsumo tras editar siguen permitidos.
-- Los movimientos históricos de pedidos, recepciones y devoluciones no guardaron
-- su línea: quedan con '' y fuera del índice (no se reescribe la tabla). Las
-- entradas, ajustes y transferencias históricas sí se validan.
ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS source_line text NOT NULL DEFAULT '';

DO $$
DECLARE
  duplicated integer;
BEGIN
  SELECT count(*) INTO duplicated FROM (
    SELECT 1 FROM stock_movements
    WHERE source_line<>'' OR source_type NOT IN ('order','purchase_receipt','purchase_return')
    GROUP BY organization_id,source_type,source_id,source_line,inventory_item_id,movement_type
    HAVING count(*)>1
  ) d;
  IF duplicated>0 THEN
    RAISE EXCEPTION 'Hay % eventos de origen con movimientos de Kárdex repetidos (mismo documento, artículo y tipo). Revisa stock_movements y stock_balances antes de aplicar 000170; no se borran movimientos automáticamente.', duplicated;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS stock_movements_source_event_idx
  ON stock_movements(organization_id,source_type,source_id,source_line,inventory_item_id,movement_type)
  WHERE source_line<>'' OR source_type NOT IN ('order','purchase_receipt','purchase_return');
