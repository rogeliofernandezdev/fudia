package postgres

import (
	"context"
	"errors"
	"fmt"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/foods-platform/foods-backend/internal/modules/mailing/application"
	"github.com/foods-platform/foods-backend/internal/modules/mailing/domain"
	"github.com/foods-platform/foods-backend/internal/platform/database"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
	"github.com/jackc/pgx/v5/pgxpool"
)

func newTestPool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("DATABASE_URL de PostgreSQL efímero no configurado")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return pool
}

func TestSettingsSeedAndToggle(t *testing.T) {
	pool := newTestPool(t)
	ctx := context.Background()
	settings := NewSettings(pool)
	stored, err := settings.All(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(stored) != 3 || !stored["signup"] || !stored["password_recovery"] || !stored["ops_alert"] {
		t.Fatalf("seed mismatch: %+v", stored)
	}
	active, err := settings.Active(ctx, "signup")
	if err != nil || !active {
		t.Fatalf("signup active=%v err=%v", active, err)
	}
	if ok, err := settings.SetActive(ctx, "signup", false); err != nil || !ok {
		t.Fatalf("toggle failed ok=%v err=%v", ok, err)
	}
	if active, _ = settings.Active(ctx, "signup"); active {
		t.Fatal("toggle did not persist")
	}
	if _, err := settings.Active(ctx, "newsletter"); err != nil {
		t.Fatalf("uncataloged lookup should not error: %v", err)
	}
	if _, err = settings.SetActive(ctx, "signup", true); err != nil {
		t.Fatalf("restore failed: %v", err)
	}
}

const testMaxAttempts = 5

// claimOwn claims until it finds the wanted message. The outbox is shared, so
// other rows may be claimed along the way; they recover when their lease ends.
func claimOwn(t *testing.T, messages *Messages, id string) *domain.ClaimedMessage {
	t.Helper()
	for range 20 {
		batch, err := messages.Claim(context.Background(), 100, 2*time.Minute, testMaxAttempts)
		if err != nil {
			t.Fatal(err)
		}
		for index := range batch {
			if batch[index].ID == id {
				return &batch[index]
			}
		}
		if len(batch) == 0 {
			return nil
		}
	}
	return nil
}

func enqueueOwn(t *testing.T, pool *pgxpool.Pool, recipient, subject string) string {
	t.Helper()
	if err := NewMessages(pool).Enqueue(context.Background(), "ops_alert", recipient, subject, "cuerpo"); err != nil {
		t.Fatal(err)
	}
	var id string
	if err := pool.QueryRow(context.Background(), `SELECT id::text FROM mailing_messages WHERE recipient=$1 AND subject=$2 ORDER BY created_at DESC LIMIT 1`, recipient, subject).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

func TestMessagesOutboxLifecycle(t *testing.T) {
	pool := newTestPool(t)
	ctx := context.Background()
	messages := NewMessages(pool)
	// Destinatario único por ejecución: la bandeja es compartida y los datos
	// de corridas anteriores no deben romper las afirmaciones.
	unique := fmt.Sprintf("lifecycle-%d@fudia.app", time.Now().UnixNano())
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM mailing_messages WHERE recipient=$1`, unique)
	})
	firstID := enqueueOwn(t, pool, unique, "Fudia · Prueba")
	first := claimOwn(t, messages, firstID)
	if first == nil || first.Attempts != 1 || first.Token == "" {
		t.Fatalf("claim must consume one attempt and issue a token: %+v", first)
	}
	if err := messages.MarkDelivered(ctx, first.ID, first.Token); err != nil {
		t.Fatal(err)
	}
	// Un mensaje ya entregado no se vuelve a reclamar ni se marca otra vez.
	if again := claimOwn(t, messages, first.ID); again != nil {
		t.Fatal("delivered message was reclaimed")
	}
	if err := messages.MarkDelivered(ctx, first.ID, first.Token); !errors.Is(err, application.ErrLeaseLost) {
		t.Fatalf("second delivery mark: %v", err)
	}
	// El fallo programa reintento y luego marca agotado.
	retryID := enqueueOwn(t, pool, unique, "Fudia · Reintento")
	retry := claimOwn(t, messages, retryID)
	if retry == nil {
		t.Fatal("retry message not claimed")
	}
	if err := messages.MarkFailed(ctx, retry.ID, retry.Token, time.Now().Add(time.Minute), "dial failed", false); err != nil {
		t.Fatal(err)
	}
	// next_attempt_at futuro: no reclamable todavía.
	if early := claimOwn(t, messages, retry.ID); early != nil {
		t.Fatal("future retry was reclaimed before its next attempt")
	}
	if _, err := pool.Exec(ctx, `UPDATE mailing_messages SET next_attempt_at=now() WHERE id=$1`, retry.ID); err != nil {
		t.Fatal(err)
	}
	second := claimOwn(t, messages, retry.ID)
	if second == nil || second.Attempts != 2 || second.Token == retry.Token {
		t.Fatalf("second claim: %+v", second)
	}
	if err := messages.MarkFailed(ctx, second.ID, second.Token, time.Now().Add(time.Minute), "dial failed", true); err != nil {
		t.Fatal(err)
	}
	list, err := messages.List(ctx, application.MessageFilter{Status: "dead", Query: unique, Page: 1, Size: 10})
	if err != nil {
		t.Fatal(err)
	}
	if list.Total < 1 || list.Items[0].Status != "dead" {
		t.Fatalf("dead list=%+v", list)
	}
}

// Un despachador que cae a mitad del envío consume su intento; al vencer la
// concesión otro lo retoma con token nuevo, el antiguo ya no escribe y al
// agotar el presupuesto el mensaje pasa a agotado en vez de reintentarse siempre.
func TestMessagesCrashMidSendFencingAndBudget(t *testing.T) {
	pool := newTestPool(t)
	ctx := context.Background()
	messages := NewMessages(pool)
	unique := fmt.Sprintf("crash-%d@fudia.app", time.Now().UnixNano())
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM mailing_messages WHERE recipient=$1`, unique)
	})
	id := enqueueOwn(t, pool, unique, "Fudia · Caída")
	var previous *domain.ClaimedMessage
	for attempt := 1; attempt <= testMaxAttempts; attempt++ {
		claimed := claimOwn(t, messages, id)
		if claimed == nil || claimed.Attempts != attempt {
			t.Fatalf("attempt %d: %+v", attempt, claimed)
		}
		// Mientras la concesión sigue vigente nadie más lo toma.
		if dup := claimOwn(t, messages, id); dup != nil {
			t.Fatalf("leased message claimed twice at attempt %d", attempt)
		}
		if previous != nil {
			if err := messages.MarkDelivered(ctx, id, previous.Token); !errors.Is(err, application.ErrLeaseLost) {
				t.Fatalf("stale token accepted: %v", err)
			}
			if err := messages.MarkFailed(ctx, id, previous.Token, time.Now(), "stale", false); !errors.Is(err, application.ErrLeaseLost) {
				t.Fatalf("stale failure accepted: %v", err)
			}
		}
		previous = claimed
		// Caída: no se marca nada; la concesión vence.
		if _, err := pool.Exec(ctx, `UPDATE mailing_messages SET claimed_until=now()-interval '1 second' WHERE id=$1`, id); err != nil {
			t.Fatal(err)
		}
	}
	if again := claimOwn(t, messages, id); again != nil {
		t.Fatalf("exhausted message claimed again: %+v", again)
	}
	var status string
	var attempts int
	if err := pool.QueryRow(ctx, `SELECT status,attempts FROM mailing_messages WHERE id=$1`, id).Scan(&status, &attempts); err != nil {
		t.Fatal(err)
	}
	if status != "dead" || attempts != testMaxAttempts {
		t.Fatalf("status=%s attempts=%d", status, attempts)
	}
	// Liberar una concesión devuelve el intento que no se usó.
	releaseID := enqueueOwn(t, pool, unique, "Fudia · Liberado")
	released := claimOwn(t, messages, releaseID)
	if released == nil {
		t.Fatal("release message not claimed")
	}
	if err := messages.Release(ctx, released.ID, released.Token); err != nil {
		t.Fatal(err)
	}
	if again := claimOwn(t, messages, releaseID); again == nil || again.Attempts != 1 {
		t.Fatalf("released message must be claimable with its attempt back: %+v", again)
	}
}

// Dos despachadores reclaman a la vez: cada mensaje queda con un solo dueño.
func TestMessagesConcurrentClaimsNeverOverlap(t *testing.T) {
	pool := newTestPool(t)
	ctx := context.Background()
	messages := NewMessages(pool)
	unique := fmt.Sprintf("concurrent-%d@fudia.app", time.Now().UnixNano())
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM mailing_messages WHERE recipient=$1`, unique)
	})
	want := map[string]bool{}
	for index := range 30 {
		want[enqueueOwn(t, pool, unique, fmt.Sprintf("Fudia · Concurrente %d", index))] = true
	}
	var mu sync.Mutex
	owners := map[string]int{}
	var wg sync.WaitGroup
	for worker := range 2 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for range 10 {
				batch, err := messages.Claim(ctx, 7, 2*time.Minute, testMaxAttempts)
				if err != nil {
					t.Error(err)
					return
				}
				mu.Lock()
				for _, message := range batch {
					if want[message.ID] {
						owners[message.ID]++
					}
				}
				mu.Unlock()
			}
			_ = worker
		}()
	}
	wg.Wait()
	if len(owners) != len(want) {
		t.Fatalf("claimed %d of %d messages", len(owners), len(want))
	}
	for id, count := range owners {
		if count != 1 {
			t.Fatalf("message %s claimed %d times", id, count)
		}
	}
}

func TestEnqueueJoinsCallerTransaction(t *testing.T) {
	pool := newTestPool(t)
	ctx := context.Background()
	unique := fmt.Sprintf("tx-%d@fudia.app", time.Now().UnixNano())
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM mailing_messages WHERE recipient=$1`, unique)
	})
	work := database.NewUnitOfWork(pool)
	tx, err := work.Begin(ctx, unitofwork.Options{})
	if err != nil {
		t.Fatal(err)
	}
	if err = NewMessages(pool).Enqueue(tx.Context(), "signup", unique, "Bienvenido", "cuerpo"); err != nil {
		t.Fatal(err)
	}
	_ = tx.Rollback(ctx)
	var count int
	if err = pool.QueryRow(ctx, `SELECT count(*) FROM mailing_messages WHERE recipient=$1`, unique).Scan(&count); err != nil || count != 0 {
		t.Fatalf("rolled back enqueue persisted: %d %v", count, err)
	}
}

// El estado de alertas es compartido: dos evaluadores simultáneos (réplicas)
// deciden un solo aviso de apertura y uno solo de resolución.
func TestAlertStatesSharedAcrossReplicas(t *testing.T) {
	pool := newTestPool(t)
	ctx := context.Background()
	key := fmt.Sprintf("test_%d", time.Now().UnixNano())
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM mailing_alert_states WHERE condition_key=$1`, key)
	})
	states := NewAlertStates(pool)
	work := database.NewUnitOfWork(pool)
	decide := func(open bool) int {
		var mu sync.Mutex
		notified := 0
		var wg sync.WaitGroup
		for range 4 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				tx, err := work.Begin(ctx, unitofwork.Options{})
				if err != nil {
					t.Error(err)
					return
				}
				defer tx.Rollback(ctx)
				var notify bool
				if open {
					notify, err = states.Open(tx.Context(), key, 30*time.Minute)
				} else {
					notify, err = states.Resolve(tx.Context(), key)
				}
				if err != nil {
					t.Error(err)
					return
				}
				if err = tx.Commit(ctx); err != nil {
					t.Error(err)
					return
				}
				if notify {
					mu.Lock()
					notified++
					mu.Unlock()
				}
			}()
		}
		wg.Wait()
		return notified
	}
	if n := decide(true); n != 1 {
		t.Fatalf("open notified %d times", n)
	}
	if n := decide(true); n != 0 {
		t.Fatalf("quiet window ignored: %d", n)
	}
	if n := decide(false); n != 1 {
		t.Fatalf("resolution notified %d times", n)
	}
	if n := decide(false); n != 0 {
		t.Fatalf("resolution repeated: %d", n)
	}
	// La ventana vencida vuelve a avisar una condición abierta.
	if n := decide(true); n != 1 {
		t.Fatalf("reopen notified %d times", n)
	}
	if _, err := pool.Exec(ctx, `UPDATE mailing_alert_states SET last_notified_at=now()-interval '31 minutes' WHERE condition_key=$1`, key); err != nil {
		t.Fatal(err)
	}
	if n := decide(true); n != 1 {
		t.Fatalf("expired window notified %d times", n)
	}
}

func TestMessagesListFilterAndSearch(t *testing.T) {
	pool := newTestPool(t)
	ctx := context.Background()
	messages := NewMessages(pool)
	if err := messages.Enqueue(ctx, "signup", "search-test@fudia.app", "Bienvenido a Fudia · Busca", "cuerpo"); err != nil {
		t.Fatal(err)
	}
	bySearch, err := messages.List(ctx, application.MessageFilter{Query: "search-test", Page: 1, Size: 10})
	if err != nil {
		t.Fatal(err)
	}
	if bySearch.Total < 1 {
		t.Fatalf("search found nothing: %+v", bySearch)
	}
	byStatus, err := messages.List(ctx, application.MessageFilter{Status: "pending", Page: 1, Size: 10})
	if err != nil {
		t.Fatal(err)
	}
	if byStatus.Total < 1 {
		t.Fatalf("pending filter found nothing: %+v", byStatus)
	}
	if _, err = messages.List(ctx, application.MessageFilter{Status: "bogus", Page: 1, Size: 10}); err != nil {
		t.Fatalf("bogus status is validated by the application, not the repo: %v", err)
	}
}
