package main

import (
	"bytes"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/foods-platform/foods-backend/internal/platform/observability"
)

func serveLogged(t *testing.T, headers map[string]string, inner http.HandlerFunc) (*httptest.ResponseRecorder, []map[string]any) {
	t.Helper()
	var out bytes.Buffer
	logger := slog.New(observability.NewContextHandler(slog.NewJSONHandler(&out, nil)))
	previous := slog.Default()
	slog.SetDefault(logger)
	defer slog.SetDefault(previous)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/items/{id}", inner)
	handler := requestLogger(logger, requestDeadline(requestTimeout, mux))
	r := httptest.NewRequest(http.MethodGet, "/v1/items/qr-capability-token", nil)
	for k, v := range headers {
		r.Header.Set(k, v)
	}
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, r)
	var records []map[string]any
	for _, line := range strings.Split(strings.TrimSpace(out.String()), "\n") {
		var record map[string]any
		if err := json.Unmarshal([]byte(line), &record); err != nil {
			t.Fatalf("log line %q: %v", line, err)
		}
		records = append(records, record)
	}
	if strings.Contains(out.String(), "qr-capability-token") {
		t.Fatalf("concrete path logged: %s", out.String())
	}
	return w, records
}

// A use-case log inside the request carries the same identifiers as the
// access line, including the caller's trace and a validated request id.
func TestRequestLoggerPropagatesIdentifiersToUseCaseLogs(t *testing.T) {
	w, records := serveLogged(t, map[string]string{
		"X-Request-ID":     "edge-req-0001",
		"X-Correlation-ID": "checkout-flow-77",
		"traceparent":      "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
	}, func(w http.ResponseWriter, r *http.Request) {
		observability.SetScope(r.Context(), "org-a", "loc-a")
		slog.WarnContext(r.Context(), "use_case_warning")
		w.WriteHeader(http.StatusNoContent)
	})
	if w.Header().Get("X-Request-ID") != "edge-req-0001" || w.Header().Get("X-Correlation-ID") != "checkout-flow-77" {
		t.Fatalf("headers not echoed: %v", w.Header())
	}
	if len(records) != 2 {
		t.Fatalf("want use-case and access lines, got %d", len(records))
	}
	for _, record := range records {
		if record["request_id"] != "edge-req-0001" || record["correlation_id"] != "checkout-flow-77" ||
			record["trace_id"] != "4bf92f3577b34da6a3ce929d0e0e4736" || record["organization_id"] != "org-a" || record["location_id"] != "loc-a" {
			t.Fatalf("missing correlation in %v", record)
		}
	}
	if records[1]["path"] != "GET /v1/items/{id}" {
		t.Fatalf("access line must use the route template: %v", records[1])
	}
}

func TestRequestLoggerReplacesUnsafeIncomingIdentifiers(t *testing.T) {
	w, records := serveLogged(t, map[string]string{
		"X-Request-ID":     "bad\"id with spaces and more",
		"X-Correlation-ID": strings.Repeat("x", 200),
		"traceparent":      "not-a-traceparent",
	}, func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusOK) })
	id := w.Header().Get("X-Request-ID")
	if observability.ExternalID(id) == "" || strings.Contains(id, "bad") {
		t.Fatalf("unsafe request id kept: %q", id)
	}
	if w.Header().Get("X-Correlation-ID") != "" {
		t.Fatal("correlation equals request id and needs no extra header")
	}
	record := records[len(records)-1]
	if record["request_id"] != id || record["correlation_id"] != id || !hexTrace(record["trace_id"]) {
		t.Fatalf("unexpected identifiers: %v", record)
	}
}

func hexTrace(v any) bool {
	s, _ := v.(string)
	if len(s) != 32 || s == strings.Repeat("0", 32) {
		return false
	}
	for _, c := range s {
		if !strings.ContainsRune("0123456789abcdef", c) {
			return false
		}
	}
	return true
}
