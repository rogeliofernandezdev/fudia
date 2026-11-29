-- Correo de la plataforma: tipos catálogo con switch por tipo y bandeja de
-- salida con reintento. El envío real ocurre fuera de las transacciones de
-- negocio: el caso de uso solo encola; un barrido reclama, envía y marca.
-- MAILING_ENABLED (entorno) es el kill-switch global que anula los switches.
CREATE TABLE mailing_settings (
  type text PRIMARY KEY CHECK (type IN ('signup','password_recovery','ops_alert')),
  active boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Alta inicial: los switches expresan intención; el kill-switch de entorno
-- mantiene todo inactivo hasta configurar el transporte.
INSERT INTO mailing_settings(type,active) VALUES
  ('signup',true),
  ('password_recovery',true),
  ('ops_alert',true);

CREATE TABLE mailing_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type text NOT NULL REFERENCES mailing_settings(type),
  recipient text NOT NULL CHECK (length(btrim(recipient)) BETWEEN 3 AND 254),
  subject text NOT NULL CHECK (length(subject) BETWEEN 1 AND 200),
  body text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','delivered','dead')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  -- Reclamo con vencimiento: un barrido caído no bloquea los reintentos.
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  claimed_until timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  CHECK ((status='pending' AND delivered_at IS NULL) OR (status='delivered' AND delivered_at IS NOT NULL) OR status='dead')
);

CREATE INDEX mailing_messages_due_idx
  ON mailing_messages(next_attempt_at)
  WHERE status='pending';
CREATE INDEX mailing_messages_list_idx
  ON mailing_messages(created_at DESC);
