-- Pause dispatchers before rollback. Pending wakeups and their revisions remain.
DROP TRIGGER async_signal_retry_reset ON async_signals;
DROP FUNCTION reset_async_signal_retry();
DROP INDEX async_signals_due_idx;
ALTER TABLE async_signals
    DROP COLUMN last_error_code,
    DROP COLUMN next_attempt_at,
    DROP COLUMN attempts,
    DROP COLUMN created_at;
