-- Preserve the age of a coalesced wakeup until Cloud Tasks accepts it.
ALTER TABLE async_signals
    ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    ADD COLUMN next_attempt_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN last_error_code text NOT NULL DEFAULT '';
UPDATE async_signals SET created_at=updated_at;

CREATE INDEX async_signals_due_idx ON async_signals(next_attempt_at, created_at, id);

-- A new committed revision deserves an immediate attempt; it does not erase
-- the oldest outstanding change's age. Failure/ACK updates are revision fenced.
CREATE FUNCTION reset_async_signal_retry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.revision <> OLD.revision THEN
        NEW.attempts := 0;
        NEW.next_attempt_at := now();
        NEW.last_error_code := '';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER async_signal_retry_reset BEFORE UPDATE ON async_signals
FOR EACH ROW EXECUTE FUNCTION reset_async_signal_retry();
