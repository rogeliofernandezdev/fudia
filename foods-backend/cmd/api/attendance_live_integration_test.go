package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/foods-platform/foods-backend/internal/platform/asyncsignals"
	"github.com/foods-platform/foods-backend/internal/platform/livestate"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

func TestAttendanceLiveDeadlineExpiresWithItsAuthorizedSource(t *testing.T) {
	db, scope := liveFixture(t)
	ctx := context.Background()
	registry := &livestate.Registry{DB: db}
	hash := make([]byte, 32)
	model, err := registry.Register(ctx, livestate.Admission{Scope: scope, SessionHash: hash}, "/v1/admin/attendance?view=marks", []string{"attendance"}, []byte(`{}`))
	if err != nil {
		t.Fatal(err)
	}
	due := time.Now().UTC().Add(2 * time.Minute).Truncate(time.Second)
	reads, scheduled := 0, 0
	projector := &livestate.Projector{Registry: registry,
		Firebase: &livestate.Firebase{Project: "synthetic", HTTP: &http.Client{Transport: liveHTTP(func(r *http.Request) (*http.Response, error) {
			if db.Stat().AcquiredConns() != 0 {
				t.Error("task publication held a database connection")
			}
			return jsonHTTP([]any{}), nil
		})}},
		Authorize: func(ctx context.Context, _ []byte, s requestscope.Scope) (context.Context, error) {
			return requestscope.With(ctx, s), nil
		},
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			reads++
			_ = json.NewEncoder(w).Encode(map[string]any{"observedAt": due.Add(-time.Minute), "rows": []any{map[string]any{"segments": []any{map[string]any{"start": due}}}}})
		}),
		Defer: func(_ context.Context, id string, at time.Time) error {
			scheduled++
			if id != model.ID || !at.Equal(due) {
				t.Fatal("incorrect authorized source deadline", id, at)
			}
			return nil
		},
	}
	signal := []asyncsignals.Signal{{Payload: json.RawMessage(fmt.Sprintf(`{"initial":%q}`, model.ID))}}
	if err = projector.Publish(ctx, signal); err != nil {
		t.Fatal(err)
	}
	if reads != 1 || scheduled != 1 {
		t.Fatal("deadline did not schedule a single task", reads, scheduled)
	}
	if _, err = db.Exec(ctx, `UPDATE live_read_models SET expires_at=now()-interval '1 second' WHERE id::text=$1`, model.ID); err != nil {
		t.Fatal(err)
	}
	if err = projector.Publish(ctx, signal); err != nil {
		t.Fatal(err)
	}
	if reads != 1 || scheduled != 1 {
		t.Fatal("a closed source was reread or rescheduled")
	}
}
