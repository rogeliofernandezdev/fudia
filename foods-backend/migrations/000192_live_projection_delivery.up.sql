-- Track the part after Tasks accepted a wakeup, without a browser heartbeat.
ALTER TABLE live_read_models
 ADD COLUMN dirty_since timestamptz,
 ADD COLUMN dirty_revision bigint NOT NULL DEFAULT 0,
 ADD COLUMN repair_after timestamptz NOT NULL DEFAULT now(),
 ADD COLUMN published_revision bigint NOT NULL DEFAULT 0,
 ADD COLUMN last_published_at timestamptz;
UPDATE live_read_models SET dirty_since=now(),dirty_revision=revision WHERE expires_at>now();
CREATE INDEX live_projection_repair_idx ON live_read_models(repair_after,dirty_since)
 WHERE dirty_since IS NOT NULL;

CREATE FUNCTION mark_live_registration_dirty() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 NEW.dirty_since := COALESCE(NEW.dirty_since,now());
 NEW.dirty_revision := GREATEST(NEW.dirty_revision,NEW.revision);
 RETURN NEW;
END $$;
CREATE TRIGGER live_registration_dirty BEFORE INSERT OR UPDATE OF revision ON live_read_models
 FOR EACH ROW EXECUTE FUNCTION mark_live_registration_dirty();

CREATE FUNCTION mark_live_signal_dirty() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE live_read_models p SET dirty_since=COALESCE(p.dirty_since,now()),
   dirty_revision=GREATEST(p.dirty_revision,NEW.revision)
 WHERE p.expires_at>now() AND (
   NEW.payload->>'initial'=p.id::text OR (
     p.principal_kind<>'partner' AND NEW.payload->>'organization'=p.organization_id::text
     AND (NEW.payload->>'location'='' OR NEW.payload->>'location'=p.location_id::text)
     AND (NEW.payload->>'topic'=ANY(p.topics) OR NEW.payload->>'topic'='access'))
   OR (p.principal_kind='partner' AND NEW.payload->>'partner'=p.partner_id::text)
   OR (NEW.payload->>'user'=p.user_id::text AND NEW.payload->>'topic'=ANY(p.topics))
 );
 RETURN NULL;
END $$;
CREATE TRIGGER live_signal_dirty AFTER INSERT OR UPDATE OF revision ON async_signals
 FOR EACH ROW WHEN(NEW.channel='firestore') EXECUTE FUNCTION mark_live_signal_dirty();

CREATE FUNCTION repair_stalled_live_models() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE claimed uuid[];
BEGIN
 WITH due AS (
   SELECT id FROM live_read_models WHERE expires_at>now()
     AND dirty_since<now()-interval '120 seconds' AND repair_after<=now()
   ORDER BY repair_after,dirty_since,id LIMIT 100 FOR UPDATE SKIP LOCKED
 ), scheduled AS (
   UPDATE live_read_models p SET repair_after=now()+interval '60 seconds'
   FROM due WHERE p.id=due.id RETURNING p.id
 ) SELECT array_agg(id) INTO claimed FROM scheduled;
 IF claimed IS NULL THEN RETURN 0; END IF;
 INSERT INTO async_signals(channel,scope,payload)
 SELECT 'firestore','initial:'||id::text,jsonb_build_object('initial',id::text) FROM unnest(claimed) id
 ON CONFLICT(channel,scope) DO UPDATE SET revision=nextval('async_signal_revision_seq'),updated_at=now();
 RETURN cardinality(claimed);
END $$;
