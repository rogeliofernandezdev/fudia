-- Fudia Pay: un cobro real se asocia a lo sumo a un pago detectado. Antes solo
-- existía UNIQUE (device_id, event_key) y nada impedía que dos notificaciones
-- apuntaran al mismo cobro. No se borra ni corrige nada automáticamente: si
-- hay datos que violan la regla, la migración se detiene para revisión manual.
DO $$
DECLARE
  duplicated record;
BEGIN
  SELECT payment_id, count(*) AS notifications INTO duplicated
  FROM pay_notifications
  WHERE payment_id IS NOT NULL
  GROUP BY payment_id
  HAVING count(*) > 1
  ORDER BY payment_id
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'pay_notifications: % notificaciones comparten el cobro %. Revisa y corrige esas asociaciones manualmente antes de aplicar la migración 000160.',
      duplicated.notifications, duplicated.payment_id;
  END IF;
END $$;

CREATE UNIQUE INDEX pay_notifications_payment_unique
  ON pay_notifications(payment_id)
  WHERE payment_id IS NOT NULL;
