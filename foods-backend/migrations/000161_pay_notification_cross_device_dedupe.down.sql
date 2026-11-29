DROP INDEX IF EXISTS pay_notifications_duplicate_of_idx;
DROP INDEX IF EXISTS pay_notifications_dedupe_idx;
ALTER TABLE pay_notifications DROP CONSTRAINT IF EXISTS pay_notifications_duplicate_not_associable;

-- Las copias registradas quedan descartadas (estado válido para el código
-- anterior). El enlace con su original es historial: la columna solo se
-- retira si no hay ninguna copia registrada.
DO $$
DECLARE
  copies bigint;
BEGIN
  SELECT count(*) INTO copies FROM pay_notifications WHERE duplicate_of IS NOT NULL;
  IF copies = 0 THEN
    ALTER TABLE pay_notifications DROP COLUMN IF EXISTS duplicate_of;
  ELSE
    RAISE NOTICE 'Se conserva pay_notifications.duplicate_of: % copias descartadas siguen enlazadas a su original.', copies;
  END IF;
END $$;
