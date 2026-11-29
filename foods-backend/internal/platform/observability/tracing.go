package observability

import (
	"context"
	"log/slog"
	"net/http"
	"os"
	"strings"
	"sync/atomic"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracehttp"
	"go.opentelemetry.io/otel/propagation"
	"go.opentelemetry.io/otel/sdk/resource"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/trace"
)

const instrumentationName = "github.com/foods-platform/foods-backend"

// activeTracer is nil unless SetupTracing installed an exporter: with tracing
// off no span is created and nothing leaves the process.
var activeTracer atomic.Pointer[trace.Tracer]

var traceContext = propagation.TraceContext{}

// TracingConfigured reports whether the standard OpenTelemetry variables ask
// for OTLP export (OTEL_EXPORTER_OTLP_ENDPOINT or its traces-specific
// variant) and the SDK is not disabled with OTEL_SDK_DISABLED=true.
func TracingConfigured() bool {
	if strings.EqualFold(strings.TrimSpace(os.Getenv("OTEL_SDK_DISABLED")), "true") {
		return false
	}
	return strings.TrimSpace(os.Getenv("OTEL_EXPORTER_OTLP_ENDPOINT")) != "" ||
		strings.TrimSpace(os.Getenv("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT")) != ""
}

// Tracer returns the configured tracer, or nil when tracing is off.
func Tracer() trace.Tracer {
	if t := activeTracer.Load(); t != nil {
		return *t
	}
	return nil
}

// SetupTracing installs an OTLP/HTTP exporter when TracingConfigured. The
// exporter reads the standard OTEL_EXPORTER_OTLP_* variables (endpoint,
// headers, timeout) and the sampler OTEL_TRACES_SAMPLER/_ARG; resource
// attributes accept OTEL_SERVICE_NAME and OTEL_RESOURCE_ATTRIBUTES. The
// returned function flushes and stops the exporter. Without configuration it
// returns a no-op and opens no connection.
func SetupTracing(ctx context.Context, service, version string) (func(context.Context) error, error) {
	if !TracingConfigured() {
		return func(context.Context) error { return nil }, nil
	}
	exporter, err := otlptracehttp.New(ctx)
	if err != nil {
		return nil, err
	}
	res, err := resource.New(ctx,
		resource.WithTelemetrySDK(),
		resource.WithAttributes(attribute.String("service.name", service), attribute.String("service.version", version)),
		resource.WithFromEnv(),
	)
	if err != nil {
		return nil, err
	}
	provider := sdktrace.NewTracerProvider(sdktrace.WithBatcher(exporter), sdktrace.WithResource(res))
	otel.SetTracerProvider(provider)
	otel.SetTextMapPropagator(propagation.NewCompositeTextMapPropagator(propagation.TraceContext{}, propagation.Baggage{}))
	otel.SetErrorHandler(otel.ErrorHandlerFunc(func(err error) {
		slog.Warn("otel_export_failed", ErrorAttrs(err)...)
	}))
	tracer := provider.Tracer(instrumentationName)
	activeTracer.Store(&tracer)
	return func(ctx context.Context) error {
		activeTracer.Store(nil)
		return provider.Shutdown(ctx)
	}, nil
}

// StartRequest reads the W3C traceparent of an incoming request and records
// the trace on the request metadata (ctx must come from With). With tracing on
// it opens the server span, a child of a valid traceparent; with tracing off
// it keeps the caller's trace id or creates one, so logs still join across
// services. The returned function ends the span with the route template, never
// the concrete URL (QR and delivery capabilities live in paths).
func StartRequest(ctx context.Context, header http.Header, method string) (context.Context, func(route string, status int)) {
	parent := traceContext.Extract(ctx, propagation.HeaderCarrier(header))
	tracer := Tracer()
	if tracer == nil {
		traceID := NewTraceID()
		if remote := trace.SpanContextFromContext(parent); remote.IsValid() {
			traceID = remote.TraceID().String()
		}
		setTrace(ctx, traceID, "")
		return ctx, func(string, int) {}
	}
	ctx, span := tracer.Start(parent, "HTTP "+method,
		trace.WithSpanKind(trace.SpanKindServer),
		trace.WithAttributes(attribute.String("http.request.method", method)))
	sc := span.SpanContext()
	setTrace(ctx, sc.TraceID().String(), sc.SpanID().String())
	return ctx, func(route string, status int) {
		if route != "" {
			span.SetName(route)
			span.SetAttributes(attribute.String("http.route", route))
		}
		span.SetAttributes(attribute.Int("http.response.status_code", status))
		if status >= 500 {
			span.SetStatus(codes.Error, "")
		}
		span.End()
	}
}

// StartJob gives one unit of background work its own log correlation: job
// names the worker and itemID, when present, is the persisted row it handles
// (outbox row, fiscal document, order), so every retry of that item shares a
// correlation_id. Without itemID a random pass id is used. A request that runs
// the job inline keeps its request_id and trace. With tracing on it also opens
// a span (child of the current one, or a new trace); the returned function
// ends it.
func StartJob(ctx context.Context, job, itemID string) (context.Context, func(error)) {
	correlation := itemID
	if correlation == "" {
		correlation = NewJobID()
	}
	parent := From(ctx)
	ctx = With(ctx, Metadata{CorrelationID: correlation, Job: job, RequestID: parent.RequestID, TraceID: parent.TraceID, SpanID: parent.SpanID})
	tracer := Tracer()
	if tracer == nil {
		return ctx, func(error) {}
	}
	ctx, span := tracer.Start(ctx, job, trace.WithSpanKind(trace.SpanKindInternal),
		trace.WithAttributes(attribute.String("fudia.job", job)))
	sc := span.SpanContext()
	setTrace(ctx, sc.TraceID().String(), sc.SpanID().String())
	return ctx, func(err error) {
		if err != nil {
			span.SetStatus(codes.Error, "")
		}
		span.End()
	}
}
