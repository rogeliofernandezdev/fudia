package postgres

import (
	"context"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/foods-platform/foods-backend/internal/modules/mailing/application"
	"github.com/foods-platform/foods-backend/internal/modules/mailing/domain"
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
	if err := messages.Enqueue(ctx, "ops_alert", unique, "Fudia · Prueba", "cuerpo"); err != nil {
		t.Fatal(err)
	}
	batch, err := messages.Claim(ctx, 10, 2*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	var first *domain.ClaimedMessage
	for index := range batch {
		if batch[index].Recipient == unique {
			first = &batch[index]
		}
	}
	if first == nil {
		t.Fatalf("claimed batch missing the new message: %+v", batch)
	}
	if err = messages.MarkDelivered(ctx, first.ID); err != nil {
		t.Fatal(err)
	}
	// Un mensaje ya entregado no se vuelve a reclamar.
	if reclaim, err := messages.Claim(ctx, 10, 2*time.Minute); err != nil {
		t.Fatal(err)
	} else {
		for index := range reclaim {
			if reclaim[index].ID == first.ID {
				t.Fatal("delivered message was reclaimed")
			}
		}
	}
	// El fallo programa reintento y luego marca agotado.
	if err = messages.Enqueue(ctx, "ops_alert", unique, "Fudia · Reintento", "cuerpo"); err != nil {
		t.Fatal(err)
	}
	var retry *domain.ClaimedMessage
	for {
		batch, err = messages.Claim(ctx, 10, 2*time.Minute)
		if err != nil {
			t.Fatal(err)
		}
		for index := range batch {
			if batch[index].Recipient == unique && batch[index].Subject == "Fudia · Reintento" {
				retry = &batch[index]
			}
		}
		if retry != nil {
			break
		}
	}
	if err = messages.MarkFailed(ctx, retry.ID, 1, time.Now().Add(time.Minute), "dial failed", false); err != nil {
		t.Fatal(err)
	}
	// next_attempt_at futuro: no reclamable todavía.
	if pending, err := messages.Claim(ctx, 10, 2*time.Minute); err != nil {
		t.Fatal(err)
	} else {
		for index := range pending {
			if pending[index].ID == retry.ID {
				t.Fatal("future retry was reclaimed before its next attempt")
			}
		}
	}
	if err = messages.MarkFailed(ctx, retry.ID, 5, time.Now().Add(time.Minute), "dial failed", true); err != nil {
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
