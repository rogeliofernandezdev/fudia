-- Keep the old trigger path for connections from a previous API revision.
-- New API and projector connections defer this work to the committed outbox.
CREATE OR REPLACE FUNCTION stage_live_projections(batch jsonb) RETURNS void LANGUAGE sql AS $$
 WITH signals AS MATERIALIZED (
   SELECT * FROM jsonb_to_recordset(batch) AS s(revision bigint,payload jsonb)
 ), pending AS MATERIALIZED (
   SELECT p.id,matched.revision
   FROM live_read_models p
   CROSS JOIN LATERAL (
     SELECT max(s.revision) AS revision FROM signals s
     WHERE s.payload->>'initial'=p.id::text OR (
       p.principal_kind<>'partner' AND s.payload->>'organization'=p.organization_id::text
       AND (s.payload->>'location'='' OR s.payload->>'location'=p.location_id::text)
       AND (s.payload->>'topic'=ANY(p.topics) OR s.payload->>'topic'='access'))
     OR (p.principal_kind='partner' AND s.payload->>'partner'=p.partner_id::text)
     OR (s.payload->>'user'=p.user_id::text AND s.payload->>'topic'=ANY(p.topics))
   ) matched
   WHERE p.expires_at>now()-interval '1 hour' AND p.dirty_revision<matched.revision
   ORDER BY p.id FOR NO KEY UPDATE OF p
 )
 UPDATE live_read_models p SET dirty_since=COALESCE(p.dirty_since,now()),
   dirty_revision=pending.revision
 FROM pending WHERE p.id=pending.id AND p.dirty_revision<pending.revision;
$$;

CREATE OR REPLACE FUNCTION mark_live_signal_dirty() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF current_setting('fudia.defer_live_projections',true) IS DISTINCT FROM 'on' THEN
   PERFORM stage_live_projections(jsonb_build_array(
     jsonb_build_object('revision',NEW.revision,'payload',NEW.payload)));
 END IF;
 RETURN NULL;
END $$;

DROP FUNCTION mark_live_projection_rows(jsonb);
ALTER TABLE async_signals DROP COLUMN live_staged_revision;
