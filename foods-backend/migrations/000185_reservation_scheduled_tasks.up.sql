-- Durable reservation boundaries. Cloud Tasks is only a clock: PostgreSQL and
-- the existing service still decide whether a reservation may expire or seat.
CREATE TABLE reservation_live_deadlines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id uuid NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  boundary text NOT NULL CHECK(boundary IN ('notice','start','expiry')),
  fire_at timestamptz NOT NULL,
  revision bigint NOT NULL DEFAULT nextval('async_signal_revision_seq'),
  enqueued_revision bigint,
  UNIQUE(reservation_id,boundary)
);
CREATE INDEX reservation_live_deadlines_due_idx ON reservation_live_deadlines(fire_at)
  WHERE enqueued_revision IS DISTINCT FROM revision;

CREATE FUNCTION schedule_reservation_live_deadlines() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IN ('pending','confirmed') THEN
    INSERT INTO reservation_live_deadlines(reservation_id,boundary,fire_at)
    SELECT NEW.id,boundary,fire_at FROM locations l CROSS JOIN LATERAL (VALUES
      ('notice',NEW.starts_at-make_interval(mins=>l.reservation_pre_notice_minutes)),
      ('start',NEW.starts_at),
      ('expiry',NEW.starts_at+make_interval(mins=>NEW.tolerance_minutes))
    ) v(boundary,fire_at) WHERE l.id=NEW.location_id
    ON CONFLICT(reservation_id,boundary) DO UPDATE
      SET fire_at=EXCLUDED.fire_at,revision=nextval('async_signal_revision_seq'),enqueued_revision=NULL
      WHERE reservation_live_deadlines.fire_at IS DISTINCT FROM EXCLUDED.fire_at;
    INSERT INTO async_signals(channel,scope,payload) VALUES('reservations','deadlines','{}')
    ON CONFLICT(channel,scope) DO UPDATE SET revision=nextval('async_signal_revision_seq'),updated_at=now();
  ELSE
    DELETE FROM reservation_live_deadlines WHERE reservation_id=NEW.id;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER reservations_schedule_live AFTER INSERT OR UPDATE OF starts_at,tolerance_minutes,status,location_id
  ON reservations FOR EACH ROW EXECUTE FUNCTION schedule_reservation_live_deadlines();

CREATE FUNCTION schedule_location_reservation_notices() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO reservation_live_deadlines(reservation_id,boundary,fire_at)
  SELECT id,'notice',starts_at-make_interval(mins=>NEW.reservation_pre_notice_minutes)
  FROM reservations WHERE location_id=NEW.id AND status IN ('pending','confirmed')
  ON CONFLICT(reservation_id,boundary) DO UPDATE SET fire_at=EXCLUDED.fire_at,
    revision=nextval('async_signal_revision_seq'),enqueued_revision=NULL;
  INSERT INTO async_signals(channel,scope,payload) VALUES('reservations','deadlines','{}')
  ON CONFLICT(channel,scope) DO UPDATE SET revision=nextval('async_signal_revision_seq'),updated_at=now();
  RETURN NULL;
END $$;
CREATE TRIGGER locations_schedule_reservation_notices AFTER UPDATE OF reservation_pre_notice_minutes ON locations
FOR EACH ROW WHEN(OLD.reservation_pre_notice_minutes IS DISTINCT FROM NEW.reservation_pre_notice_minutes)
EXECUTE FUNCTION schedule_location_reservation_notices();

INSERT INTO reservation_live_deadlines(reservation_id,boundary,fire_at)
SELECT r.id,v.boundary,v.fire_at FROM reservations r JOIN locations l ON l.id=r.location_id
CROSS JOIN LATERAL (VALUES
 ('notice',r.starts_at-make_interval(mins=>l.reservation_pre_notice_minutes)),
 ('start',r.starts_at),('expiry',r.starts_at+make_interval(mins=>r.tolerance_minutes))
) v(boundary,fire_at) WHERE r.status IN ('pending','confirmed');
