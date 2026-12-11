-- A wakeup is committed with the business outbox. Coalesce by venue, never
-- send HTTP inside the transaction, and retain the signal until Tasks accepts it.
CREATE SEQUENCE async_signal_revision_seq;
CREATE TABLE async_signals (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    channel text NOT NULL,
    scope text NOT NULL,
    revision bigint NOT NULL DEFAULT nextval('async_signal_revision_seq'),
    payload jsonb NOT NULL DEFAULT '{}'::jsonb,
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (channel, scope)
);

CREATE FUNCTION signal_concierge_tasks() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO async_signals(channel, scope)
    VALUES ('concierge', NEW.organization_id::text || ':' || NEW.location_id::text)
    ON CONFLICT (channel, scope) DO UPDATE
      SET revision=nextval('async_signal_revision_seq'), updated_at=now();
    RETURN NEW;
END $$;

CREATE TRIGGER customer_notice_task_signal AFTER INSERT ON customer_notices
FOR EACH ROW EXECUTE FUNCTION signal_concierge_tasks();
CREATE TRIGGER delivery_message_task_signal AFTER INSERT ON delivery_partner_messages
FOR EACH ROW EXECUTE FUNCTION signal_concierge_tasks();

-- Existing pending notices are found by Scheduler's bounded reconciliation.
