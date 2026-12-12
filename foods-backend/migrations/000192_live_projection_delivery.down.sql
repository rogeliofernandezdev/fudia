DROP FUNCTION repair_stalled_live_models();
DROP TRIGGER live_signal_dirty ON async_signals;
DROP FUNCTION mark_live_signal_dirty();
DROP TRIGGER live_registration_dirty ON live_read_models;
DROP FUNCTION mark_live_registration_dirty();
DROP INDEX live_projection_repair_idx;
ALTER TABLE live_read_models DROP COLUMN dirty_since,DROP COLUMN dirty_revision,
 DROP COLUMN repair_after,DROP COLUMN published_revision,DROP COLUMN last_published_at;
