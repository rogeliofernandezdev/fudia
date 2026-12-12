// Package asyncsignals delivers coalesced, durable wakeups after a SQL commit.
package asyncsignals

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type Signal struct {
	ID       string          `json:"id"`
	Channel  string          `json:"channel"`
	Scope    string          `json:"scope"`
	Revision int64           `json:"revision"`
	Payload  json.RawMessage `json:"payload"`
}

type Sender interface {
	Send(context.Context, []Signal) error
}
type SenderFunc func(context.Context, []Signal) error

func (f SenderFunc) Send(ctx context.Context, signals []Signal) error { return f(ctx, signals) }

type Fanout []Sender

func (f Fanout) Send(ctx context.Context, signals []Signal) error {
	var failures []error
	for _, sender := range f {
		if err := sender.Send(ctx, signals); err != nil {
			failures = append(failures, err)
		}
	}
	return errors.Join(failures...)
}

type Dispatcher struct {
	DB      *pgxpool.Pool
	Senders map[string]Sender
}

func (d *Dispatcher) Dispatch(ctx context.Context) error {
	channels := make([]string, 0, len(d.Senders))
	for channel := range d.Senders {
		channels = append(channels, channel)
	}
	if len(channels) == 0 {
		return nil
	}
	rows, err := d.DB.Query(ctx, `SELECT id::text,channel,scope,revision,payload FROM async_signals
		WHERE channel=ANY($1::text[]) AND next_attempt_at<=now()
		ORDER BY created_at,id LIMIT 100`, channels)
	if err != nil {
		return err
	}
	groups := map[string][]Signal{}
	for rows.Next() {
		var s Signal
		if err := rows.Scan(&s.ID, &s.Channel, &s.Scope, &s.Revision, &s.Payload); err != nil {
			rows.Close()
			return err
		}
		groups[s.Channel] = append(groups[s.Channel], s)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	// No connection/transaction is held during any remote request. Duplicate
	// dispatchers use the same stable task names; conditional acknowledgement
	// preserves a signal updated while its previous revision was in flight.
	var failures []error
	for channel, signals := range groups {
		if ctx.Err() != nil {
			return errors.Join(append(failures, ctx.Err())...)
		}
		data, err := json.Marshal(signals)
		if err != nil {
			return err
		}
		if err := d.Senders[channel].Send(ctx, signals); err != nil {
			failures = append(failures, fmt.Errorf("signal delivery %s: %w", channel, err))
			// Retain every failed wakeup indefinitely. Scheduler retries it with
			// bounded exponential backoff; another channel can still make progress.
			// Do not store provider errors, capabilities or business payloads.
			retryCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
			_, retryErr := d.DB.Exec(retryCtx, `UPDATE async_signals s SET
				attempts=LEAST(s.attempts,1000000)+1,last_error_code='enqueue_failed',
				next_attempt_at=now()+make_interval(secs=>LEAST(60,power(2,LEAST(s.attempts,6)))::int)
				FROM jsonb_to_recordset($1::jsonb) AS failed(id uuid,revision bigint)
				WHERE s.id=failed.id AND s.revision=failed.revision`, data)
			cancel()
			if retryErr != nil {
				failures = append(failures, retryErr)
			}
			continue
		}
		_, err = d.DB.Exec(ctx, `DELETE FROM async_signals s USING jsonb_to_recordset($1::jsonb)
			AS done(id uuid,revision bigint) WHERE s.id=done.id AND s.revision=done.revision`, data)
		if err != nil {
			failures = append(failures, err)
		}
	}
	return errors.Join(failures...)
}
