package asyncsignals

import (
	"context"
	"errors"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func signalTestDB(t *testing.T) *pgxpool.Pool {
	t.Helper()
	raw := os.Getenv("DATABASE_URL")
	if raw == "" {
		t.Skip("DATABASE_URL no configurado")
	}
	u, err := url.Parse(raw)
	if err != nil || (u.Hostname() != "127.0.0.1" && u.Hostname() != "localhost") || !strings.Contains(u.Path, "_test") {
		t.Fatal("signal tests require an isolated localhost _test database")
	}
	pool, err := pgxpool.New(context.Background(), raw)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return pool
}

func TestDispatchAcknowledgesUnlockedSignalsWhileAnotherTransactionHoldsARow(t *testing.T) {
	db := signalTestDB(t)
	ctx := context.Background()
	channel := t.Name()
	t.Cleanup(func() { _, _ = db.Exec(ctx, `DELETE FROM async_signals WHERE channel=$1`, channel) })
	if _, err := db.Exec(ctx, `INSERT INTO async_signals(channel,scope) VALUES($1,'held'),($1,'free')`, channel); err != nil {
		t.Fatal(err)
	}
	tx, err := db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `SELECT id FROM async_signals WHERE channel=$1 AND scope='held' FOR UPDATE`, channel); err != nil {
		t.Fatal(err)
	}
	dispatcher := &Dispatcher{DB: db, Senders: map[string]Sender{channel: SenderFunc(func(context.Context, []Signal) error {
		return nil
	})}}
	bounded, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	if err := dispatcher.Dispatch(bounded); err != nil {
		t.Fatal(err)
	}
	var remaining string
	if err := db.QueryRow(ctx, `SELECT scope FROM async_signals WHERE channel=$1`, channel).Scan(&remaining); err != nil || remaining != "held" {
		t.Fatalf("expected the locked signal to remain, got %q: %v", remaining, err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if err := dispatcher.Dispatch(ctx); err != nil {
		t.Fatal(err)
	}
	var count int
	if err := db.QueryRow(ctx, `SELECT count(*) FROM async_signals WHERE channel=$1`, channel).Scan(&count); err != nil || count != 0 {
		t.Fatalf("expected replay to acknowledge the remaining signal, got %d: %v", count, err)
	}
}

func TestDurableSignalRecoversAfterCommitAndFailedPublisher(t *testing.T) {
	db := signalTestDB(t)
	ctx := context.Background()
	channel := t.Name()
	t.Cleanup(func() { _, _ = db.Exec(ctx, `DELETE FROM async_signals WHERE channel=$1`, channel) })
	tx, err := db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	var id string
	if err = tx.QueryRow(ctx, `INSERT INTO async_signals(channel,scope) VALUES($1,'order') RETURNING id::text`, channel).Scan(&id); err != nil {
		t.Fatal(err)
	}
	if err = tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	// The process can disappear here: only the durable SQL row survives.
	failed := &Dispatcher{DB: db, Senders: map[string]Sender{channel: SenderFunc(func(context.Context, []Signal) error { return errors.New("unavailable") })}}
	if err = failed.Dispatch(ctx); err == nil {
		t.Fatal("publisher failure must be reported")
	}
	var attempts int
	var due, created time.Time
	var code string
	if err = db.QueryRow(ctx, `SELECT attempts,next_attempt_at,created_at,last_error_code FROM async_signals WHERE id=$1`, id).Scan(&attempts, &due, &created, &code); err != nil {
		t.Fatal(err)
	}
	if attempts != 1 || !due.After(created) || code != "enqueue_failed" {
		t.Fatalf("missing durable retry: %d %s", attempts, code)
	}
	calls := 0
	restarted := &Dispatcher{DB: db, Senders: map[string]Sender{channel: SenderFunc(func(_ context.Context, batch []Signal) error {
		calls++
		if len(batch) != 1 || batch[0].ID != id {
			t.Fatal("signal identity changed")
		}
		return nil
	})}}
	if err = restarted.Dispatch(ctx); err != nil {
		t.Fatal(err)
	}
	if calls != 0 {
		t.Fatal("a write request must not bypass persisted backoff")
	}
	if _, err = db.Exec(ctx, `UPDATE async_signals SET next_attempt_at=now()-interval '1 second' WHERE id=$1`, id); err != nil {
		t.Fatal(err)
	}
	if err = restarted.Dispatch(ctx); err != nil {
		t.Fatal(err)
	}
	if err = restarted.Dispatch(ctx); err != nil {
		t.Fatal(err)
	}
	if calls != 1 {
		t.Fatalf("acknowledged signal sent %d times", calls)
	}
}

func TestSignalFailureDoesNotBlockAnotherChannel(t *testing.T) {
	db := signalTestDB(t)
	ctx := context.Background()
	bad, good := t.Name()+"_bad", t.Name()+"_good"
	t.Cleanup(func() {
		_, _ = db.Exec(ctx, `DELETE FROM async_signals WHERE channel=ANY($1::text[])`, []string{bad, good})
	})
	if _, err := db.Exec(ctx, `INSERT INTO async_signals(channel,scope) VALUES($1,'order'),($2,'order')`, bad, good); err != nil {
		t.Fatal(err)
	}
	calls := 0
	d := &Dispatcher{DB: db, Senders: map[string]Sender{
		bad:  SenderFunc(func(context.Context, []Signal) error { return errors.New("unavailable") }),
		good: SenderFunc(func(context.Context, []Signal) error { calls++; return nil }),
	}}
	if err := d.Dispatch(ctx); err == nil {
		t.Fatal("failure was hidden")
	}
	if calls != 1 {
		t.Fatal("unrelated channel was blocked")
	}
	var count int
	if err := db.QueryRow(ctx, `SELECT count(*) FROM async_signals WHERE channel=$1`, bad).Scan(&count); err != nil || count != 1 {
		t.Fatalf("failed signal lost: %d %v", count, err)
	}
}

func TestSlowChannelCannotDelayAlertEnqueue(t *testing.T) {
	db := signalTestDB(t)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	slow, alert := t.Name()+"_slow", t.Name()+"_alert"
	t.Cleanup(func() {
		_, _ = db.Exec(context.Background(), `DELETE FROM async_signals WHERE channel=ANY($1::text[])`, []string{slow, alert})
	})
	if _, err := db.Exec(ctx, `INSERT INTO async_signals(channel,scope) VALUES($1,'order'),($2,'order')`, slow, alert); err != nil {
		t.Fatal(err)
	}
	started, enqueued := make(chan struct{}), make(chan struct{})
	d := &Dispatcher{DB: db, Senders: map[string]Sender{
		slow: SenderFunc(func(ctx context.Context, _ []Signal) error {
			close(started)
			select {
			case <-enqueued:
				return nil
			case <-ctx.Done():
				return ctx.Err()
			}
		}),
		alert: SenderFunc(func(ctx context.Context, _ []Signal) error {
			select {
			case <-started:
				close(enqueued)
				return nil
			case <-ctx.Done():
				return ctx.Err()
			}
		}),
	}}
	if err := d.Dispatch(ctx); err != nil {
		t.Fatalf("alert waited for unrelated channel: %v", err)
	}
	var remaining int
	if err := db.QueryRow(ctx, `SELECT count(*) FROM async_signals WHERE channel=ANY($1::text[])`, []string{slow, alert}).Scan(&remaining); err != nil || remaining != 0 {
		t.Fatalf("signals not acknowledged: %d %v", remaining, err)
	}
}

func TestNewSignalRevisionSurvivesInFlightFailureAndAcknowledgement(t *testing.T) {
	db := signalTestDB(t)
	ctx := context.Background()
	channel := t.Name()
	t.Cleanup(func() { _, _ = db.Exec(ctx, `DELETE FROM async_signals WHERE channel=$1`, channel) })
	for _, fail := range []bool{true, false} {
		var id string
		if err := db.QueryRow(ctx, `INSERT INTO async_signals(channel,scope,created_at) VALUES($1,'order',now()-interval '10 minutes') RETURNING id::text`, channel).Scan(&id); err != nil {
			t.Fatal(err)
		}
		var original time.Time
		if err := db.QueryRow(ctx, `SELECT created_at FROM async_signals WHERE id=$1`, id).Scan(&original); err != nil {
			t.Fatal(err)
		}
		d := &Dispatcher{DB: db, Senders: map[string]Sender{channel: SenderFunc(func(context.Context, []Signal) error {
			_, err := db.Exec(ctx, `UPDATE async_signals SET revision=nextval('async_signal_revision_seq'),updated_at=now() WHERE id=$1`, id)
			if err != nil {
				return err
			}
			if fail {
				return errors.New("unavailable")
			}
			return nil
		})}}
		err := d.Dispatch(ctx)
		if (err != nil) != fail {
			t.Fatalf("unexpected dispatch result: %v", err)
		}
		var attempts int
		var created time.Time
		var due bool
		if err = db.QueryRow(ctx, `SELECT attempts,created_at,next_attempt_at<=now() FROM async_signals WHERE id=$1`, id).Scan(&attempts, &created, &due); err != nil {
			t.Fatal(err)
		}
		if attempts != 0 || !created.Equal(original) || !due {
			t.Fatal("old delivery changed the new revision or erased the oldest pending age")
		}
		if _, err = db.Exec(ctx, `DELETE FROM async_signals WHERE id=$1`, id); err != nil {
			t.Fatal(err)
		}
	}
}
