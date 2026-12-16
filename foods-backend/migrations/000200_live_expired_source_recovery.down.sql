CREATE OR REPLACE FUNCTION mark_live_signal_dirty() RETURNS trigger LANGUAGE plpgsql AS $$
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

UPDATE live_read_models
SET throttle_ms=5000
WHERE throttle_ms=0 AND source LIKE '/v1/admin/orders?%' AND source LIKE '%attention=true%';
