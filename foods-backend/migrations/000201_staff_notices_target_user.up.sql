-- Aviso dirigido a un usuario puntual (p. ej. el mozo asignado a una mesa
-- con cuenta abierta). Cuando es NULL, el aviso llega a toda la audiencia.
ALTER TABLE staff_notices
  ADD COLUMN target_user_id uuid;

ALTER TABLE staff_notices
  ADD CONSTRAINT staff_notices_target_user_fk
  FOREIGN KEY (target_user_id, organization_id)
  REFERENCES users(id, organization_id)
  ON DELETE SET NULL;

CREATE INDEX staff_notices_target_user_idx
  ON staff_notices(organization_id, location_id, target_user_id, created_at DESC)
  WHERE target_user_id IS NOT NULL;

-- Al atender o resolver un llamado al mozo, las campanas abiertas del local
-- retiran el aviso compartido en vivo.
CREATE TRIGGER concierge_handoffs_live AFTER UPDATE ON concierge_handoffs
  FOR EACH ROW EXECUTE FUNCTION notify_live_change('notices', 'row');
