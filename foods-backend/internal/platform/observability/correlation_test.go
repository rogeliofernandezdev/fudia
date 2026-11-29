package observability

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/foods-platform/foods-backend/internal/platform/apperror"
)

func TestExternalIDAcceptsOnlyBoundedPlainIdentifiers(t *testing.T) {
	for value, ok := range map[string]bool{
		"0b6f1c2e-7d4a-4f1e-9b8a-2d3c4e5f6a7b": true,
		"req_123456":                           true,
		"svc.edge:42-ab":                       true,
		"short":                                false,
		strings.Repeat("a", 65):                false,
		"abc def ghi":                          false,
		"abcdefgh\nlevel=ERROR":                false,
		`abcdefgh"},"x":"`:                     false,
		"ñandú-123456":                         false,
	} {
		if got := ExternalID(value) != ""; got != ok {
			t.Fatalf("ExternalID(%q)=%v want %v", value, got, ok)
		}
	}
}

func decodeLog(t *testing.T, raw []byte) map[string]any {
	t.Helper()
	var record map[string]any
	if err := json.Unmarshal(raw, &record); err != nil {
		t.Fatalf("invalid log line %s: %v", raw, err)
	}
	return record
}

func TestContextHandlerEnrichesRecordsWithoutDuplicates(t *testing.T) {
	t.Setenv("GOOGLE_CLOUD_PROJECT", "")
	var out bytes.Buffer
	logger := slog.New(NewContextHandler(slog.NewJSONHandler(&out, nil)))
	ctx := With(context.Background(), Metadata{RequestID: "req-12345678", CorrelationID: "corr-12345678"})
	SetScope(ctx, "org-1", "loc-1")
	setTrace(ctx, "4bf92f3577b34da6a3ce929d0e0e4736", "00f067aa0ba902b7")
	logger.InfoContext(ctx, "use_case_event", "correlation_id", "explicit-value")
	record := decodeLog(t, out.Bytes())
	want := map[string]string{"request_id": "req-12345678", "correlation_id": "explicit-value", "trace_id": "4bf92f3577b34da6a3ce929d0e0e4736", "span_id": "00f067aa0ba902b7", "organization_id": "org-1", "location_id": "loc-1"}
	for k, v := range want {
		if record[k] != v {
			t.Fatalf("%s=%v want %s in %s", k, record[k], v, out.String())
		}
	}
	if strings.Count(out.String(), `"correlation_id"`) != 1 {
		t.Fatalf("duplicated key: %s", out.String())
	}
	out.Reset()
	logger.Info("no_context_event")
	if strings.Contains(out.String(), "request_id") {
		t.Fatalf("record without context enriched: %s", out.String())
	}
}

func TestContextHandlerAddsCloudTraceWhenProjectIsKnown(t *testing.T) {
	t.Setenv("GOOGLE_CLOUD_PROJECT", "demo-project")
	var out bytes.Buffer
	logger := slog.New(NewContextHandler(slog.NewJSONHandler(&out, nil)))
	ctx := With(context.Background(), Metadata{RequestID: "req-12345678"})
	setTrace(ctx, "4bf92f3577b34da6a3ce929d0e0e4736", "")
	logger.WarnContext(ctx, "event")
	record := decodeLog(t, out.Bytes())
	if record["logging.googleapis.com/trace"] != "projects/demo-project/traces/4bf92f3577b34da6a3ce929d0e0e4736" {
		t.Fatalf("missing cloud trace: %s", out.String())
	}
}

var hexTrace = regexp.MustCompile(`^[0-9a-f]{32}$`)

func TestStartRequestKeepsValidTraceparentAndCreatesOneOtherwise(t *testing.T) {
	activeTracer.Store(nil)
	for header, inherit := range map[string]bool{
		"00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01": true,
		"00-00000000000000000000000000000000-00f067aa0ba902b7-01": false,
		"garbage": false,
		"":        false,
	} {
		h := http.Header{}
		if header != "" {
			h.Set("traceparent", header)
		}
		ctx := With(context.Background(), Metadata{RequestID: "req-12345678"})
		ctx, end := StartRequest(ctx, h, "GET")
		end("GET /x", 200)
		got := From(ctx).TraceID
		if !hexTrace.MatchString(got) || got == "00000000000000000000000000000000" {
			t.Fatalf("%q: invalid trace id %q", header, got)
		}
		if inherit != (got == "4bf92f3577b34da6a3ce929d0e0e4736") {
			t.Fatalf("%q: inherit=%v got %q", header, inherit, got)
		}
	}
}

func TestStartJobCorrelatesByItemAndKeepsRequest(t *testing.T) {
	activeTracer.Store(nil)
	ctx, end := StartJob(context.Background(), "fiscal_document", "doc-row-id")
	end(nil)
	if m := From(ctx); m.CorrelationID != "doc-row-id" || m.Job != "fiscal_document" {
		t.Fatalf("job metadata %+v", m)
	}
	request := With(context.Background(), Metadata{RequestID: "req-12345678", CorrelationID: "req-12345678", TraceID: "4bf92f3577b34da6a3ce929d0e0e4736"})
	ctx, _ = StartJob(request, "delivery_dispatch", "order-row-id")
	if m := From(ctx); m.RequestID != "req-12345678" || m.TraceID != "4bf92f3577b34da6a3ce929d0e0e4736" || m.CorrelationID != "order-row-id" {
		t.Fatalf("inline job lost request: %+v", m)
	}
	ctx, _ = StartJob(context.Background(), "reservation_sweep", "")
	if !hexTrace.MatchString(From(ctx).CorrelationID) {
		t.Fatalf("pass without item needs a generated id: %+v", From(ctx))
	}
}

func TestErrorAttrsClassifyWithoutMessages(t *testing.T) {
	wrapped := apperror.Wrap(apperror.Unavailable, "fiscal_documents_unavailable", "No pudimos leer el archivo.", fmt.Errorf("dial tcp 10.0.0.1:5432 password=secret: %w", context.DeadlineExceeded))
	attrs := fmt.Sprint(ErrorAttrs(wrapped))
	for _, want := range []string{"error_code fiscal_documents_unavailable", "error_kind timeout"} {
		if !strings.Contains(attrs, want) {
			t.Fatalf("missing %q in %s", want, attrs)
		}
	}
	for _, leaked := range []string{"secret", "10.0.0.1", "No pudimos"} {
		if strings.Contains(attrs, leaked) {
			t.Fatalf("leaked %q in %s", leaked, attrs)
		}
	}
	if got := fmt.Sprint(ErrorAttrs(errors.New("plain"))); strings.Contains(got, "error_kind") {
		t.Fatalf("unexpected kind: %s", got)
	}
}

func TestTracingStaysOffWithoutEndpoint(t *testing.T) {
	t.Setenv("OTEL_EXPORTER_OTLP_ENDPOINT", "")
	t.Setenv("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT", "")
	shutdown, err := SetupTracing(context.Background(), "foods-backend", "test")
	if err != nil || Tracer() != nil {
		t.Fatalf("tracing must stay off: err=%v", err)
	}
	if err = shutdown(context.Background()); err != nil {
		t.Fatal(err)
	}
	t.Setenv("OTEL_EXPORTER_OTLP_ENDPOINT", "http://127.0.0.1:1")
	t.Setenv("OTEL_SDK_DISABLED", "true")
	if TracingConfigured() {
		t.Fatal("OTEL_SDK_DISABLED must win")
	}
}

// With an endpoint, spans continue the caller's trace and are exported over
// OTLP/HTTP when the process flushes.
func TestTracingExportsServerSpansOverOTLPHTTP(t *testing.T) {
	var received atomic.Int32
	collector := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		if r.URL.Path == "/v1/traces" {
			received.Add(1)
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer collector.Close()
	t.Setenv("OTEL_SDK_DISABLED", "")
	t.Setenv("OTEL_EXPORTER_OTLP_ENDPOINT", collector.URL)
	t.Setenv("OTEL_TRACES_SAMPLER", "parentbased_always_on")
	shutdown, err := SetupTracing(context.Background(), "foods-backend", "test")
	if err != nil || Tracer() == nil {
		t.Fatalf("tracing not enabled: %v", err)
	}
	h := http.Header{}
	h.Set("traceparent", "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01")
	ctx, end := StartRequest(With(context.Background(), Metadata{RequestID: "req-12345678"}), h, "POST")
	jobCtx, endJob := StartJob(ctx, "fiscal_document", "doc-row-id")
	endJob(nil)
	end("POST /v1/orders", 201)
	m := From(ctx)
	if m.TraceID != "4bf92f3577b34da6a3ce929d0e0e4736" || m.SpanID == "" || m.SpanID == "00f067aa0ba902b7" {
		t.Fatalf("server span must continue the trace with its own span: %+v", m)
	}
	if From(jobCtx).TraceID != m.TraceID {
		t.Fatalf("inline job must stay in the request trace")
	}
	flush, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err = shutdown(flush); err != nil {
		t.Fatal(err)
	}
	if received.Load() == 0 {
		t.Fatal("no spans exported")
	}
	if Tracer() != nil {
		t.Fatal("tracer must be cleared after shutdown")
	}
}
