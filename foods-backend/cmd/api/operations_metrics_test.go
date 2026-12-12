package main

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	reportapp "github.com/foods-platform/foods-backend/internal/modules/reporting/application"
	reportpg "github.com/foods-platform/foods-backend/internal/modules/reporting/infrastructure/postgres"
	"github.com/foods-platform/foods-backend/internal/platform/observability"
	"github.com/jackc/pgx/v5/pgxpool"
)

// assertExposition checks the rules Prometheus enforces on the text format:
// one TYPE line per family, declared before its samples, samples contiguous.
func assertExposition(t *testing.T, body string) {
	t.Helper()
	typed := map[string]bool{}
	closed := map[string]bool{}
	current := ""
	for _, line := range strings.Split(strings.TrimSpace(body), "\n") {
		if strings.HasPrefix(line, "# TYPE ") {
			name := strings.Fields(line)[2]
			if typed[name] {
				t.Fatalf("duplicate TYPE for %s", name)
			}
			typed[name] = true
			continue
		}
		name := line
		if i := strings.IndexAny(line, "{ "); i >= 0 {
			name = line[:i]
		}
		for _, suffix := range []string{"_bucket", "_sum", "_count"} {
			if base := strings.TrimSuffix(name, suffix); base != name && typed[base] && strings.HasPrefix(base, "fudia_http_duration") {
				name = base
			}
		}
		if name != current {
			if closed[name] {
				t.Fatalf("family %s is not contiguous", name)
			}
			if current != "" {
				closed[current] = true
			}
			current = name
		}
		if !typed[name] {
			t.Fatalf("sample before TYPE: %s", line)
		}
	}
}

func TestOperationalMetricsAreGroupedPerFamily(t *testing.T) {
	var b bytes.Buffer
	writeProcessMetrics(&b, processState{dbUp: true, ready: false, operationalUp: true})
	writeOperationalMetrics(&b, []reportapp.OperationalMetric{
		{Name: "fudia_outbox_pending_count", Queue: "customer", Value: 1},
		{Name: "fudia_outbox_dead_count", Queue: "customer", Value: 0},
		{Name: "fudia_outbox_pending_count", Queue: "fiscal", Value: 2},
		{Name: "fudia_pay_unassociated_count", Value: 3},
	})
	out := b.String()
	assertExposition(t, out)
	for _, want := range []string{"fudia_db_up 1", "fudia_ready 0", `fudia_build_info{version="`, `fudia_outbox_pending_count{queue="fiscal"} 2`, "fudia_pay_unassociated_count 3"} {
		if !strings.Contains(out, want) {
			t.Fatalf("missing %q in\n%s", want, out)
		}
	}
}

// Against a migrated PostgreSQL: the endpoint answers every queue, the new
// mailing/latency/retry families and pool waits; once terminating it reports
// fudia_ready 0 without failing the scrape.
func TestOperationsMetricsEndpointWithDatabase(t *testing.T) {
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("DATABASE_URL no configurado")
	}
	pool, err := pgxpool.New(context.Background(), url)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	key := strings.Repeat("k", 32)
	t.Setenv("FUDIA_OPERATIONS_KEY", key)
	lifetime, terminate := context.WithCancel(context.Background())
	defer terminate()
	mux := http.NewServeMux()
	registerOperations(mux, lifetime, pool, observability.NewHTTPMetrics())
	scrape := func() string {
		r := httptest.NewRequest(http.MethodGet, "/internal/operations/metrics", nil)
		r.Header.Set("X-Fudia-Operations-Key", key)
		w := httptest.NewRecorder()
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		mux.ServeHTTP(w, r.WithContext(ctx))
		if w.Code != http.StatusOK {
			t.Fatalf("status %d: %s", w.Code, w.Body.String())
		}
		return w.Body.String()
	}
	out := scrape()
	assertExposition(t, out)
	wanted := []string{"fudia_db_up 1", "fudia_ready 1", "fudia_operational_metrics_up 1",
		"fudia_db_pool_canceled_acquires_total", "fudia_db_pool_acquire_duration_seconds_total", "fudia_db_pool_acquires_total",
		"fudia_fiscal_rejected_recent_count", "fudia_delivery_stalled_count"}
	wanted = append(wanted, `fudia_live_projection_pending_count{queue="firestore"}`, `fudia_live_projection_oldest_age_seconds{queue="firestore"}`)
	for _, channel := range []string{"firestore", "concierge"} {
		for _, family := range []string{"fudia_async_signal_pending_count", "fudia_async_signal_oldest_age_seconds", "fudia_async_signal_retrying_count", "fudia_async_signal_stalled_count"} {
			wanted = append(wanted, family+`{queue="`+channel+`"}`)
		}
	}
	for _, queue := range []string{"customer", "delivery", "fiscal", "mailing"} {
		for _, family := range []string{"fudia_outbox_pending_count", "fudia_outbox_dead_count", "fudia_outbox_oldest_age_seconds", "fudia_outbox_retrying_count",
			"fudia_outbox_published_recent_count", "fudia_outbox_published_after_retry_recent_count", "fudia_outbox_publish_latency_avg_seconds", "fudia_outbox_publish_latency_max_seconds"} {
			wanted = append(wanted, family+`{queue="`+queue+`"}`)
		}
	}
	for _, want := range wanted {
		if !strings.Contains(out, want) {
			t.Fatalf("missing %s in\n%s", want, out)
		}
	}
	for _, forbidden := range []string{"organization", "location", "tenant"} {
		if strings.Contains(out, forbidden) {
			t.Fatalf("tenant label %q exposed", forbidden)
		}
	}
	terminate()
	if out = scrape(); !strings.Contains(out, "fudia_ready 0") || !strings.Contains(out, "fudia_db_up 1") {
		t.Fatalf("terminating instance must report not ready:\n%s", out)
	}
}

func TestLiveSignalBacklogReachesOperationalAlerts(t *testing.T) {
	db, _ := liveFixture(t)
	ctx := context.Background()
	var id string
	err := db.QueryRow(ctx, `INSERT INTO async_signals(channel,scope,created_at,attempts,last_error_code)
		VALUES('firestore','diagnostic-test',now()-interval '3 minutes',5,'enqueue_failed') RETURNING id::text`).Scan(&id)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _, _ = db.Exec(ctx, `DELETE FROM async_signals WHERE id=$1`, id) })
	reports := reportapp.NewOperationalReports(reportpg.New(db))
	snapshot, err := (operationalConditions{db: db, reports: reports}).Snapshot(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if snapshot.LiveSignalStalled < 1 || snapshot.LiveSignalOldestAgeSeconds < 179 {
		t.Fatalf("live backlog not available to alert evaluator: %+v", snapshot)
	}
}
