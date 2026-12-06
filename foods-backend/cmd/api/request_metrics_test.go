package main

import (
	"bytes"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/foods-platform/foods-backend/internal/platform/observability"
)

func TestRequestDeadlinePreservesSafeRouteForLogsAndMetrics(t *testing.T) {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /qr/{capability}", func(w http.ResponseWriter, r *http.Request) {
		observability.RecordDatabaseWork(r.Context(), 3, 10*time.Millisecond)
		w.WriteHeader(204)
	})
	metrics := observability.NewHTTPMetrics()
	var logs bytes.Buffer
	handler := requestLogger(slog.New(slog.NewJSONHandler(&logs, nil)), requestDeadline(time.Second, mux), metrics)
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, httptest.NewRequest("GET", "/qr/private-capability", nil))
	var output bytes.Buffer
	metrics.WritePrometheus(&output)
	if !strings.Contains(logs.String(), `"db_queries":3`) || !strings.Contains(output.String(), `fudia_http_db_queries_total{method="GET",route="GET /qr/{capability}"} 3`) {
		t.Fatalf("database work missing: logs=%s metrics=%s", logs.String(), output.String())
	}
	for _, text := range []string{logs.String(), output.String()} {
		if !strings.Contains(text, "GET /qr/{capability}") || strings.Contains(text, "private-capability") {
			t.Fatalf("missing route template or exposed capability: %s", text)
		}
	}
}
