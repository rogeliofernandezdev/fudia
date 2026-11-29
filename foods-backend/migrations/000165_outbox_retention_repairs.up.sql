-- Retención acotada de bandejas terminadas y auditoría de reencolados manuales.
-- Índices parciales para borrar por antigüedad sin recorrer las filas vivas.
-- En tablas grandes de producción, crearlos antes con CONCURRENTLY.
CREATE INDEX IF NOT EXISTS customer_notices_dispatched_idx
  ON customer_notices(dispatched_at) WHERE status='dispatched';
CREATE INDEX IF NOT EXISTS delivery_partner_messages_dispatched_idx
  ON delivery_partner_messages(dispatched_at) WHERE status='dispatched';
CREATE INDEX IF NOT EXISTS mailing_messages_terminal_idx
  ON mailing_messages(created_at) WHERE status IN ('delivered','dead');

-- Cada reencolado efectivo deja una fila: quién (etiqueta operativa, sin correo
-- ni datos personales), qué clase, cuántos y los intentos previos de cada
-- elemento técnico. La vista previa (dryRun) no escribe nada. No hay texto
-- libre: el ticket es una referencia corta del incidente.
CREATE TABLE operation_repairs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  action text NOT NULL CHECK (action IN ('requeue')),
  kind text NOT NULL CHECK (kind IN ('customer_notice','delivery_message','mailing')),
  operator text NOT NULL CHECK (operator ~ '^[a-z0-9][a-z0-9._-]{1,63}$'),
  ticket text NOT NULL DEFAULT '' CHECK (ticket ~ '^[A-Za-z0-9._#:-]{0,64}$'),
  affected integer NOT NULL CHECK (affected >= 0),
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX operation_repairs_created_idx ON operation_repairs(created_at DESC);
