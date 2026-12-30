ALTER TABLE async_signals ADD COLUMN live_staged_revision bigint NOT NULL DEFAULT 0;

CREATE FUNCTION mark_live_projection_rows(batch jsonb) RETURNS void LANGUAGE sql AS $$
 WITH signals AS MATERIALIZED (
   SELECT payload FROM jsonb_to_recordset(batch) AS s(payload jsonb)
 ), pending AS MATERIALIZED (
   SELECT p.id FROM live_read_models p
   WHERE p.expires_at>now()-interval '1 hour' AND EXISTS (
     SELECT 1 FROM signals s WHERE s.payload->>'initial'=p.id::text OR (
       p.principal_kind<>'partner' AND s.payload->>'organization'=p.organization_id::text
       AND (s.payload->>'location'='' OR s.payload->>'location'=p.location_id::text)
       AND (s.payload->>'topic'=ANY(p.topics) OR s.payload->>'topic'='access'))
     OR (p.principal_kind='partner' AND s.payload->>'partner'=p.partner_id::text)
     OR (s.payload->>'user'=p.user_id::text AND s.payload->>'topic'=ANY(p.topics))
   )
   ORDER BY p.id FOR NO KEY UPDATE OF p
 )
 UPDATE live_read_models p SET dirty_since=COALESCE(p.dirty_since,now()),
   dirty_revision=nextval('async_signal_revision_seq')
 FROM pending WHERE p.id=pending.id;
$$;

CREATE OR REPLACE FUNCTION stage_live_projections(batch jsonb) RETURNS void LANGUAGE plpgsql AS $$
DECLARE unstaged jsonb;
BEGIN
 -- Outbox revisions can be allocated in a different order from commits.
 -- Deduplicate on the signal itself and advance the projection generation after committing.
 SELECT jsonb_agg(jsonb_build_object('id',s.id,'revision',s.revision,'payload',s.payload))
 INTO unstaged
 FROM jsonb_to_recordset(batch) AS b(id uuid,revision bigint)
 JOIN async_signals s ON s.id=b.id AND s.revision=b.revision
 WHERE s.channel='firestore' AND s.live_staged_revision<>s.revision AND NOT s.payload ? 'initial';
 IF unstaged IS NULL THEN RETURN; END IF;

 PERFORM mark_live_projection_rows(unstaged);

 -- A concurrent business update can supersede the signal. Leave that row
 -- for a later dispatch instead of waiting while holding projection locks.
 WITH current_signals AS MATERIALIZED (
   SELECT s.id,s.revision
   FROM jsonb_to_recordset(unstaged) AS b(id uuid,revision bigint)
   JOIN async_signals s ON s.id=b.id AND s.revision=b.revision
   ORDER BY s.id FOR NO KEY UPDATE OF s SKIP LOCKED
 )
 UPDATE async_signals s SET live_staged_revision=c.revision
 FROM current_signals c WHERE s.id=c.id AND s.revision=c.revision;
END $$;

CREATE OR REPLACE FUNCTION mark_live_signal_dirty() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF current_setting('fudia.defer_live_projections',true) IS DISTINCT FROM 'on' THEN
   PERFORM mark_live_projection_rows(jsonb_build_array(jsonb_build_object('payload',NEW.payload)));
 END IF;
 RETURN NULL;
END $$;
