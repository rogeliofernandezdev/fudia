package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/asyncsignals"
	"github.com/foods-platform/foods-backend/internal/platform/livestate"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/jackc/pgx/v5/pgxpool"
)

type liveHTTP func(*http.Request) (*http.Response, error)

func (f liveHTTP) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func jsonHTTP(value any) *http.Response {
	data, _ := json.Marshal(value)
	return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(string(data)))}
}

func liveFixture(t *testing.T) (*pgxpool.Pool, requestscope.Scope) {
	t.Helper()
	if os.Getenv("FUDIA_LIVE_INTEGRATION") != "1" {
		t.Skip("isolated live integration database required")
	}
	cfg, err := pgxpool.ParseConfig(os.Getenv("DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	cloudAcceptance := os.Getenv("FUDIA_ACCEPTANCE_CLOUD") == "1212" && cfg.ConnConfig.Database == "foods_acceptance_1212" && cfg.ConnConfig.Host == "10.60.1.2"
	if !cloudAcceptance && (cfg.ConnConfig.Host != "127.0.0.1" || !strings.Contains(cfg.ConnConfig.Database, "_test")) {
		t.Fatal("live integration tests require an isolated localhost test database")
	}
	cfg.MaxConns = 2
	db, err := pgxpool.NewWithConfig(context.Background(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	var scope requestscope.Scope
	err = db.QueryRow(context.Background(), `INSERT INTO organizations(legal_name,trade_name,tax_id)
 VALUES('Live synthetic','Live synthetic',lpad(nextval('async_signal_revision_seq')::text,11,'0')) RETURNING id::text`).Scan(&scope.OrganizationID)
	if err != nil {
		t.Fatal(err)
	}
	err = db.QueryRow(context.Background(), `WITH
 l AS(INSERT INTO locations(organization_id,name,code,fiscal_profile_id) SELECT organization_id,'Local sintético','test',id FROM organization_fiscal_profiles WHERE organization_id=$1 AND is_default RETURNING id),
 u AS(INSERT INTO users(organization_id,email,full_name,password_hash) VALUES($1,'test-'||$1::text||'@example.invalid','Live test','unused') RETURNING id)
 SELECT l.id::text,u.id::text FROM l,u`, scope.OrganizationID).Scan(&scope.LocationID, &scope.UserID)
	if err != nil {
		t.Fatal(err)
	}
	return db, scope
}

func TestLiveProjectionFullContentIsolationPaginationAndRevocation(t *testing.T) {
	db, scope := liveFixture(t)
	ctx := context.Background()
	registry := &livestate.Registry{DB: db}
	hash := make([]byte, 32)
	hash[0] = 1
	for i := range 27 {
		if _, err := registry.Register(ctx, livestate.Admission{Scope: scope, SessionHash: hash}, fmt.Sprintf("/v1/admin/orders?page=%d", i), []string{"orders"}, []byte(`{"items":[]}`)); err != nil {
			t.Fatal(err)
		}
	}
	var other requestscope.Scope
	otherDB, other := liveFixture(t)
	_ = otherDB
	if _, err := registry.Register(ctx, livestate.Admission{Scope: other, SessionHash: hash}, "/v1/admin/notices", []string{"orders"}, []byte(`{"items":[]}`)); err != nil {
		t.Fatal(err)
	}
	writes := []map[string]any{}
	revoked := false
	remote := &http.Client{Transport: liveHTTP(func(r *http.Request) (*http.Response, error) {
		if db.Stat().AcquiredConns() != 0 {
			t.Error("remote I/O held a PostgreSQL connection")
		}
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Fatal(err)
		}
		if strings.HasSuffix(r.URL.Path, ":batchGet") {
			return jsonHTTP([]any{}), nil
		}
		for _, raw := range body["writes"].([]any) {
			write := raw.(map[string]any)
			writes = append(writes, write)
			if strings.Contains(write["update"].(map[string]any)["name"].(string), "liveAccess") {
				revoked = true
			}
		}
		return jsonHTTP(map[string]any{}), nil
	})}
	projector := &livestate.Projector{Registry: registry, Firebase: &livestate.Firebase{HTTP: remote, Project: "demo-fudia-live"}}
	projector.Authorize = func(c context.Context, _ []byte, expected requestscope.Scope) (context.Context, error) {
		if expected != scope {
			t.Fatal("another company was selected")
		}
		return requestscope.With(c, expected), nil
	}
	var reads atomic.Int32
	projector.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !livestate.IsReplay(r.Context()) {
			t.Error("read was not reauthorized")
		}
		reads.Add(1)
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprintf(w, `{"items":[{"message":"Pedido listo para recoger"}],"source":%q}`, r.URL.String())
	})
	signal := asyncsignals.Signal{Payload: json.RawMessage(fmt.Sprintf(`{"organization":%q,"location":%q,"topic":"orders"}`, scope.OrganizationID, scope.LocationID))}
	continuations := 0
	projector.Continue = func(c context.Context, s []asyncsignals.Signal, cursor string) error {
		continuations++
		return projector.PublishPage(c, s, cursor)
	}
	if err := projector.Publish(ctx, []asyncsignals.Signal{signal}); err != nil {
		t.Fatal(err)
	}
	if reads.Load() != 27 || len(writes) != 27 || continuations != 1 {
		t.Fatalf("reads=%d writes=%d continuations=%d", reads.Load(), len(writes), continuations)
	}
	payload := writes[0]["update"].(map[string]any)["fields"].(map[string]any)["payload"].(map[string]any)["stringValue"].(string)
	if !strings.Contains(payload, "Pedido listo para recoger") {
		t.Fatal("full payload missing")
	}
	projector.Authorize = func(context.Context, []byte, requestscope.Scope) (context.Context, error) {
		return nil, apperror.New(apperror.Unavailable, "database_unavailable", "retry")
	}
	if err := projector.Publish(ctx, []asyncsignals.Signal{signal}); err == nil || revoked {
		t.Fatal("temporary auth failure must retry without revoking")
	}
	projector.Authorize = func(context.Context, []byte, requestscope.Scope) (context.Context, error) {
		return nil, apperror.New(apperror.Unauthenticated, "session_expired", "expired")
	}
	if err := projector.Publish(ctx, []asyncsignals.Signal{signal}); err != nil {
		t.Fatal(err)
	}
	if !revoked || reads.Load() != 27 {
		t.Fatal("revoked sessions read business data")
	}
}

func TestLiveCaptureDoesNotRegisterUnauthorizedResponses(t *testing.T) {
	db, scope := liveFixture(t)
	registry := &livestate.Registry{DB: db}
	ctx := context.Background()
	for _, status := range []int{200, 403} {
		request := httptest.NewRequest("GET", fmt.Sprintf("/v1/admin/notices?case=%d", status), nil)
		request.Header.Set("X-Fudia-Live", "1")
		handler := registry.Capture(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			livestate.Admit(r.Context(), scope, "test-session")
			w.WriteHeader(status)
			fmt.Fprint(w, `{"items":[{"message":"Mensaje completo"}]}`)
		}), nil)
		out := httptest.NewRecorder()
		handler.ServeHTTP(out, request)
		if (out.Header().Get("X-Fudia-Live-Source") != "") != (status == 200) {
			t.Fatal("unauthorized response was registered")
		}
	}
	var count int
	if err := db.QueryRow(ctx, `SELECT count(*) FROM live_read_models WHERE organization_id=$1`, scope.OrganizationID).Scan(&count); err != nil || count != 1 {
		t.Fatalf("registered=%d err=%v", count, err)
	}
}

func TestLiveHeavyViewsCoalesceAndPublishTheLastChange(t *testing.T) {
	db, scope := liveFixture(t)
	ctx := context.Background()
	registry := &livestate.Registry{DB: db}
	model, err := registry.Register(ctx, livestate.Admission{Scope: scope, SessionHash: make([]byte, 32)}, "/v1/admin/dashboard?period=today", []string{"orders"}, []byte(`{"latest":0}`))
	if err != nil {
		t.Fatal(err)
	}
	latest, reads := 1, 0
	var payload string
	remote := &http.Client{Transport: liveHTTP(func(r *http.Request) (*http.Response, error) {
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		if strings.HasSuffix(r.URL.Path, ":batchGet") {
			return jsonHTTP([]any{}), nil
		}
		payload = body["writes"].([]any)[0].(map[string]any)["update"].(map[string]any)["fields"].(map[string]any)["payload"].(map[string]any)["stringValue"].(string)
		return jsonHTTP(map[string]any{}), nil
	})}
	projector := &livestate.Projector{Registry: registry, Firebase: &livestate.Firebase{HTTP: remote, Project: "demo-fudia-live"},
		Authorize: func(c context.Context, _ []byte, _ requestscope.Scope) (context.Context, error) { return c, nil },
		Handler:   http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { reads++; fmt.Fprintf(w, `{"latest":%d}`, latest) })}
	var scheduled []time.Time
	projector.Defer = func(_ context.Context, id string, at time.Time) error {
		if id != model.ID {
			t.Fatal("wrong deferred source")
		}
		scheduled = append(scheduled, at)
		return nil
	}
	signals := []asyncsignals.Signal{{Payload: json.RawMessage(fmt.Sprintf(`{"initial":%q}`, model.ID))}}
	if err := projector.Publish(ctx, signals); err != nil {
		t.Fatal(err)
	}
	latest = 2
	for range 3 {
		if err := projector.Publish(ctx, signals); err != nil {
			t.Fatal(err)
		}
	}
	if reads != 1 || len(scheduled) != 3 || !scheduled[0].Equal(scheduled[2]) {
		t.Fatalf("reads=%d schedules=%v", reads, scheduled)
	}
	if _, err := db.Exec(ctx, `UPDATE live_read_models SET refresh_after=now()-interval '1 second' WHERE id=$1`, model.ID); err != nil {
		t.Fatal(err)
	}
	if err := projector.Publish(ctx, signals); err != nil {
		t.Fatal(err)
	}
	if reads != 2 || payload != `{"latest":2}` {
		t.Fatalf("final change lost: reads=%d payload=%s", reads, payload)
	}
}

type reservationTaskService struct{ calls int }

func (s *reservationTaskService) ExpireOverdue(context.Context) (int, error) {
	s.calls++
	return 0, nil
}
func (s *reservationTaskService) RetainForfeitedDeposits(context.Context) (int, error) { return 0, nil }
func TestReservationTasksKeepOldSchedulesHarmless(t *testing.T) {
	db, scope := liveFixture(t)
	ctx := context.Background()
	var id string
	err := db.QueryRow(ctx, `INSERT INTO reservations(organization_id,location_id,customer_name,starts_at,guests,status)
   VALUES($1,$2,'Synthetic reservation',now()+interval '1 hour',2,'confirmed') RETURNING id::text`, scope.OrganizationID, scope.LocationID).Scan(&id)
	if err != nil {
		t.Fatal(err)
	}
	type sent struct {
		Name         string
		ScheduleTime time.Time
		HTTPRequest  map[string]any
	}
	tasks := []sent{}
	publisher := &asyncsignals.Tasks{Queue: "projects/demo/locations/us-central1/queues/concierge", Target: "https://api.example.test", Identity: "tasks@demo.iam.gserviceaccount.com", Path: "/internal/live/reservation-tick",
		Client: &http.Client{Transport: liveHTTP(func(r *http.Request) (*http.Response, error) {
			var body struct{ Task sent }
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
				t.Fatal(err)
			}
			tasks = append(tasks, body.Task)
			return jsonHTTP(map[string]any{}), nil
		})}}
	service := &reservationTaskService{}
	deadlines := reservationDeadlines{db: db, tasks: publisher, service: service}
	// Other tests may leave deadlines: isolate the fixture's schedules.
	if _, err := db.Exec(ctx, `UPDATE reservation_live_deadlines SET enqueued_revision=revision WHERE reservation_id<>$1`, id); err != nil {
		t.Fatal(err)
	}
	if err := deadlines.dispatch(ctx); err != nil {
		t.Fatal(err)
	}
	if len(tasks) != 3 {
		t.Fatalf("scheduled %d boundaries", len(tasks))
	}
	for _, task := range tasks {
		if task.ScheduleTime.IsZero() {
			t.Fatal("missing scheduleTime")
		}
	}
	if err := deadlines.dispatch(ctx); err != nil || len(tasks) != 3 {
		t.Fatal("already scheduled tasks were recreated")
	}
	var old reservationTick
	if err := db.QueryRow(ctx, `SELECT id::text,revision FROM reservation_live_deadlines WHERE reservation_id=$1 AND boundary='start'`, id).Scan(&old.ID, &old.Revision); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(ctx, `UPDATE reservations SET starts_at=now()-interval '1 minute' WHERE id=$1`, id); err != nil {
		t.Fatal(err)
	}
	if err := deadlines.tick(ctx, old); err != nil || service.calls != 0 {
		t.Fatal("old task modified rescheduled reservation")
	}
	var current reservationTick
	if err := db.QueryRow(ctx, `SELECT id::text,revision FROM reservation_live_deadlines WHERE reservation_id=$1 AND boundary='start'`, id).Scan(&current.ID, &current.Revision); err != nil {
		t.Fatal(err)
	}
	if err := deadlines.tick(ctx, current); err != nil || service.calls != 1 {
		t.Fatalf("current boundary: calls=%d error=%v", service.calls, err)
	}
	if err := deadlines.tick(ctx, current); err != nil || service.calls != 1 {
		t.Fatal("repeated completed task was not a no-op")
	}
	if _, err := db.Exec(ctx, `UPDATE reservations SET status='cancelled' WHERE id=$1`, id); err != nil {
		t.Fatal(err)
	}
	var count int
	if err := db.QueryRow(ctx, `SELECT count(*) FROM reservation_live_deadlines WHERE reservation_id=$1`, id).Scan(&count); err != nil || count != 0 {
		t.Fatal("cancelled reservation retains active schedules")
	}
}

func TestLiveRenewalRecoversOnlyMissedUpdatesAndReportsMissingSources(t *testing.T) {
	db, scope := liveFixture(t)
	ctx := context.Background()
	registry := &livestate.Registry{DB: db}
	admission := livestate.Admission{Scope: scope, SessionHash: make([]byte, 32)}
	model, err := registry.Register(ctx, admission, "/v1/admin/orders/floor", []string{"orders"}, []byte("{}"))
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(ctx, "UPDATE live_read_models SET expires_at=now()-interval '8 minutes',dirty_since=NULL WHERE id=$1", model.ID)
	if err != nil {
		t.Fatal(err)
	}
	clean, err := registry.Renew(ctx, model.UID, []string{model.ID})
	if err != nil || clean.Queued || len(clean.Missing) != 0 {
		t.Fatalf("clean expired source: %+v %v", clean, err)
	}
	_, err = db.Exec(ctx, "UPDATE live_read_models SET expires_at=now()-interval '8 minutes' WHERE id=$1", model.ID)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(ctx, "INSERT INTO async_signals(channel,scope,payload) VALUES('firestore',$1,jsonb_build_object('topic','orders','organization',$2::text,'location',$3::text))", "test:"+model.ID, scope.OrganizationID, scope.LocationID)
	if err != nil {
		t.Fatal(err)
	}
	foreign, err := registry.Renew(ctx, "another-user", []string{model.ID})
	if err != nil || foreign.Queued || len(foreign.Missing) != 1 {
		t.Fatalf("foreign source: %+v %v", foreign, err)
	}
	recovered, err := registry.Renew(ctx, model.UID, []string{model.ID})
	if err != nil || !recovered.Queued || len(recovered.Missing) != 0 {
		t.Fatalf("missed change: %+v %v", recovered, err)
	}
	again, err := registry.Renew(ctx, model.UID, []string{model.ID})
	if err != nil || again.Queued {
		t.Fatalf("technical renewal enqueued another read: %+v %v", again, err)
	}
}
