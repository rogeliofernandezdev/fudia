-- Bandeja de correo con fencing: el reclamo incrementa los intentos y genera un
-- token de procesamiento; solo quien conserva el token marca entregado o
-- fallido. Un despachador caído a mitad del envío consume su intento y, al
-- agotar el presupuesto, el mensaje pasa a 'dead' en vez de reintentarse para
-- siempre. Aditiva: una imagen anterior ignora la columna.
ALTER TABLE mailing_messages ADD COLUMN processing_token uuid;

-- Estado persistido de las alertas operativas por condición. Compartido entre
-- réplicas y reinicios: una condición abierta avisa una vez por ventana de
-- silencio y su resolución avisa una sola vez.
CREATE TABLE mailing_alert_states (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  condition_key text NOT NULL UNIQUE CHECK (condition_key ~ '^[a-z][a-z0-9_]{1,63}$'),
  state text NOT NULL CHECK (state IN ('open','resolved')),
  opened_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  last_notified_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((state='open' AND resolved_at IS NULL) OR (state='resolved' AND resolved_at IS NOT NULL))
);
