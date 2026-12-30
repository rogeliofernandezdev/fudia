package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/foods-platform/foods-backend/internal/platform/asyncsignals"
	"github.com/foods-platform/foods-backend/internal/platform/livestate"
)

func TestDeferredLiveSignalCommitsWhileProjectionIsLocked(t *testing.T) {
	db, scope := liveFixture(t)
	ctx := context.Background()
	registry := &livestate.Registry{DB: db}
	registerAndAcknowledge := func() livestate.Model {
		t.Helper()
		model, err := registry.Register(ctx, livestate.Admission{Scope: scope, SessionHash: []byte(strings.Repeat("d", 32))},
			"/v1/admin/pos/orders", []string{"orders", "payments"}, []byte(`{"items":[]}`))
		if err != nil {
			t.Fatal(err)
		}
		if err := db.QueryRow(ctx, `SELECT dirty_revision FROM live_read_models WHERE id=$1`, model.ID).Scan(&model.DirtyRevision); err != nil {
			t.Fatal(err)
		}
		if err := registry.Acknowledge(ctx, []livestate.Model{model}); err != nil {
			t.Fatal(err)
		}
		return model
	}
	model := registerAndAcknowledge()
	held, err := db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer held.Rollback(ctx)
	if _, err := held.Exec(ctx, `SELECT id FROM live_read_models WHERE id=$1 FOR NO KEY UPDATE`, model.ID); err != nil {
		t.Fatal(err)
	}
	writeCtx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	write, err := db.Begin(writeCtx)
	if err != nil {
		t.Fatal(err)
	}
	defer write.Rollback(ctx)
	if _, err := write.Exec(writeCtx, `SET LOCAL fudia.defer_live_projections='on'; SET LOCAL lock_timeout='1s'`); err != nil {
		t.Fatal(err)
	}
	signalScope := scope.OrganizationID + ":" + scope.LocationID + ":payments"
	if _, err := write.Exec(writeCtx, `SELECT emit_live_change($1)`, signalScope); err != nil {
		t.Fatalf("projection row blocked the business commit: %v", err)
	}
	if err := held.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	// Register and publish again while the earlier business write is still
	// uncommitted. Its signal number will be older than this new registration.
	model = registerAndAcknowledge()
	if err := write.Commit(writeCtx); err != nil {
		t.Fatal(err)
	}
	var signal asyncsignals.Signal
	if err := db.QueryRow(ctx, `SELECT id::text,revision,payload FROM async_signals WHERE channel='firestore' AND scope=$1`, signalScope).
		Scan(&signal.ID, &signal.Revision, &signal.Payload); err != nil {
		t.Fatal(err)
	}
	if signal.Revision >= model.DirtyRevision {
		t.Fatalf("expected an older signal, got %d with registration generation %d", signal.Revision, model.DirtyRevision)
	}
	check := func(wantDirty bool, wantRevision int64) {
		t.Helper()
		var dirty bool
		var revision int64
		err := db.QueryRow(ctx, `SELECT dirty_since IS NOT NULL,dirty_revision FROM live_read_models WHERE id=$1`, model.ID).Scan(&dirty, &revision)
		if err != nil || dirty != wantDirty || revision != wantRevision {
			t.Fatalf("dirty=%v revision=%d: %v, want %v %d", dirty, revision, err, wantDirty, wantRevision)
		}
	}
	check(false, model.DirtyRevision)
	if err := registry.StageSignals(ctx, []asyncsignals.Signal{signal}); err != nil {
		t.Fatal(err)
	}
	var generation int64
	if err := db.QueryRow(ctx, `SELECT dirty_revision FROM live_read_models WHERE id=$1`, model.ID).Scan(&generation); err != nil {
		t.Fatal(err)
	}
	if generation <= model.DirtyRevision {
		t.Fatalf("late signal did not advance generation %d, got %d", model.DirtyRevision, generation)
	}
	check(true, generation)
	if err := registry.Acknowledge(ctx, []livestate.Model{model}); err != nil {
		t.Fatal(err)
	}
	check(true, generation)
	model.DirtyRevision = generation
	model.Version = generation
	if err := registry.Acknowledge(ctx, []livestate.Model{model}); err != nil {
		t.Fatal(err)
	}
	if err := registry.StageSignals(ctx, []asyncsignals.Signal{signal}); err != nil {
		t.Fatal(err)
	}
	check(false, generation)
}

func TestProjectionWorkerKeepsAdministrativeRoutesPrivate(t *testing.T) {
	handler := projectionWorkerHandler(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusTeapot)
	}))
	for path, want := range map[string]int{
		"/health/ready": http.StatusTeapot, "/internal/live/publish": http.StatusTeapot,
		"/v1/admin/orders": http.StatusNotFound, "/v1/admin/payments": http.StatusNotFound,
	} {
		out := httptest.NewRecorder()
		handler.ServeHTTP(out, httptest.NewRequest(http.MethodPost, path, nil))
		if out.Code != want {
			t.Errorf("%s returned %d, want %d", path, out.Code, want)
		}
	}
}
