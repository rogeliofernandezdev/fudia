-- Fudia Pay: dos teléfonos del mismo local con la misma cuenta de Yape/Plin
-- reportan el mismo pago real. La segunda copia se guarda (el dispositivo
-- recibe éxito y la trazabilidad se conserva), queda descartada y enlazada a
-- la primera, y no se puede asociar a ningún pedido. La regla de
-- identificación vive en paydetect (docs/16_FUDIA_PAY.md).
ALTER TABLE pay_notifications
  ADD COLUMN IF NOT EXISTS duplicate_of uuid REFERENCES pay_notifications(id) ON DELETE SET NULL;

COMMENT ON COLUMN pay_notifications.duplicate_of IS
  'Notificación original del mismo pago reportada por otro dispositivo (o con el mismo número de operación). Una copia nunca se asocia a un pedido.';

-- Una copia nunca se asocia ni se cobra: queda descartada sin pedido ni cobro.
ALTER TABLE pay_notifications
  ADD CONSTRAINT pay_notifications_duplicate_not_associable
  CHECK (duplicate_of IS NULL OR (status = 'dismissed' AND order_id IS NULL AND payment_id IS NULL));

-- Búsqueda del original: mismo local, proveedor y monto, cerca de la hora del pago.
CREATE INDEX IF NOT EXISTS pay_notifications_dedupe_idx
  ON pay_notifications(location_id, provider, amount, occurred_at)
  WHERE duplicate_of IS NULL;

-- Copias ya enlazadas a un original (una por dispositivo).
CREATE INDEX IF NOT EXISTS pay_notifications_duplicate_of_idx
  ON pay_notifications(duplicate_of, device_id)
  WHERE duplicate_of IS NOT NULL;
