-- Dos reservas activas de la misma mesa no pueden cruzar sus horarios. Repite
-- exactamente la validación de la aplicación (`Reservations.Overlaps`): estados
-- pending, confirmed y seated; horario [inicio, inicio + duración) semiabierto,
-- sin la tolerancia de llegada (la tolerancia solo decide el vencimiento y la
-- ocupación al sentar). La aplicación conserva su validación y su bloqueo de la
-- mesa; la restricción cierra la carrera si ambos se saltan.
-- `timestamptz + interval` no es IMMUTABLE; el rango se arma en UTC sin zona,
-- donde sumar minutos da el mismo instante.
CREATE EXTENSION IF NOT EXISTS btree_gist;

DO $$
DECLARE
  overlapping integer;
BEGIN
  SELECT count(*) INTO overlapping
  FROM reservations a
  JOIN reservations b
    ON b.organization_id=a.organization_id AND b.location_id=a.location_id AND b.table_id=a.table_id
   AND b.id>a.id AND b.status IN ('pending','confirmed','seated')
   AND a.starts_at < b.starts_at + make_interval(mins=>b.duration_minutes)
   AND a.starts_at + make_interval(mins=>a.duration_minutes) > b.starts_at
  WHERE a.table_id IS NOT NULL AND a.status IN ('pending','confirmed','seated');
  IF overlapping>0 THEN
    RAISE EXCEPTION 'Hay % pares de reservas activas de la misma mesa con horarios cruzados. Reprograma, cambia de mesa o cancela una de cada par antes de aplicar 000169.', overlapping;
  END IF;
END $$;

ALTER TABLE reservations
  ADD CONSTRAINT reservations_table_no_overlap EXCLUDE USING gist (
    organization_id WITH =,
    location_id WITH =,
    table_id WITH =,
    tsrange(starts_at AT TIME ZONE 'UTC', (starts_at AT TIME ZONE 'UTC') + make_interval(mins=>duration_minutes), '[)') WITH &&
  ) WHERE (table_id IS NOT NULL AND status IN ('pending','confirmed','seated'));
