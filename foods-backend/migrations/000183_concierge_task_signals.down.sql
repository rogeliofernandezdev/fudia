DROP TRIGGER customer_notice_task_signal ON customer_notices;
DROP TRIGGER delivery_message_task_signal ON delivery_partner_messages;
DROP FUNCTION signal_concierge_tasks();
DROP TABLE async_signals;
DROP SEQUENCE async_signal_revision_seq;
