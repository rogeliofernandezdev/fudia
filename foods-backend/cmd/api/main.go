package main

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	deliveryapp "github.com/foods-platform/foods-backend/internal/modules/delivery/application"
	"github.com/foods-platform/foods-backend/internal/modules/einvoicing/application"
	paydetectapp "github.com/foods-platform/foods-backend/internal/modules/paydetect/application"
	paydetectpg "github.com/foods-platform/foods-backend/internal/modules/paydetect/infrastructure/postgres"
	"github.com/foods-platform/foods-backend/internal/platform/config"
	"github.com/foods-platform/foods-backend/internal/platform/database"
	"github.com/foods-platform/foods-backend/internal/platform/observability"
	"github.com/foods-platform/foods-backend/internal/platform/realtime"
)

var version = "dev"

const requestTimeout = 30 * time.Second
const responseTimeout = 35 * time.Second

type healthResponse struct {
	Status  string `json:"status"`
	Service string `json:"service"`
	Version string `json:"version"`
}

func main() {
	logger := slog.New(observability.NewContextHandler(slog.NewJSONHandler(os.Stdout, nil)))
	slog.SetDefault(logger)
	if err := config.LoadDotEnv(".env"); err != nil {
		logger.Error("configuration_unavailable", observability.ErrorAttrs(err)...)
		os.Exit(1)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	shutdownTracing, err := observability.SetupTracing(ctx, "foods-backend", version)
	if err != nil {
		// Tracing is optional: the API keeps serving without exported spans.
		logger.Warn("tracing_unavailable", observability.ErrorAttrs(err)...)
		shutdownTracing = func(context.Context) error { return nil }
	}
	deferredProjections := os.Getenv("LIVE_DEFERRED_PROJECTIONS") == "true"
	projectionWorker := os.Getenv("LIVE_PROJECTION_WORKER_ONLY") == "true"
	if (projectionWorker && !deferredProjections) ||
		(deferredProjections && (os.Getenv("LIVE_TRANSPORT") != "firestore" || os.Getenv("LIVE_TASKS_QUEUE") == "")) {
		logger.Error("projection_mode_requires_firestore_queue")
		os.Exit(1)
	}
	var dbParams map[string]string
	if deferredProjections {
		dbParams = map[string]string{"fudia.defer_live_projections": "on"}
	}
	db, err := database.OpenWithRuntimeParams(ctx, dbParams)
	if err != nil {
		logger.Error("database_unavailable", observability.ErrorAttrs(err)...)
		os.Exit(1)
	}
	defer db.Close()
	if deferredProjections {
		var installed bool
		if err := db.QueryRow(ctx, `SELECT to_regprocedure('mark_live_projection_rows(jsonb)') IS NOT NULL`).Scan(&installed); err != nil || !installed {
			logger.Error("projection_migration_unavailable", observability.ErrorAttrs(err)...)
			os.Exit(1)
		}
	}
	reportDB, err := database.NewReportPool(ctx, db)
	if err != nil {
		logger.Error("report_pool_unavailable", observability.ErrorAttrs(err)...)
		os.Exit(1)
	}
	defer reportDB.Close()
	images, closeImages, err := configureProductImages(ctx, db)
	if err != nil {
		logger.Error("image_configuration_unavailable", observability.ErrorAttrs(err)...)
		os.Exit(1)
	}
	defer closeImages()
	// Firestore distribuye DTO autorizados; no hay transporte SSE de respaldo.
	liveModels, err := configureLiveData(ctx, db)
	if err != nil {
		logger.Error("live_configuration_unavailable", observability.ErrorAttrs(err)...)
		os.Exit(1)
	}
	liveEvents := realtime.Events{}
	if liveModels != nil {
		liveEvents.Bootstrap = liveModels.bootstrap
		liveEvents.PublicBootstrap = liveModels.publicBootstrap
		liveEvents.PublicRead = liveModels.publicRead
		liveEvents.Projector = liveModels.projector
	}
	api, maintenance, reservations, mailingMaintenance := newAPI(db, reportDB, images, liveEvents, configurePayPush(ctx, logger))
	mux := api.Routes()
	payMaintenance := paydetectapp.NewMaintenance(paydetectpg.New(db))
	if liveModels == nil {
		go sweepDeliveryDispatch(ctx, logger, maintenance)
		go sweepReservations(ctx, logger, reservations)
		go sweepPayPairing(ctx, logger, payMaintenance)
		go purgeRateLimits(ctx, logger, database.NewRateLimits(db))
		go sweepMailing(ctx, logger, mailingMaintenance.service)
		go evaluateMailingAlerts(ctx, logger, mailingMaintenance.alerts)
		go runRetention(ctx, logger, db)
		go sweepFiscalDocuments(ctx, logger, maintenance.documents)
	} else {
		liveModels.reservations = reservations
		fast, slow := scheduledMaintenance(db, maintenance, reservations, payMaintenance, mailingMaintenance)
		liveModels.maintain = func(c context.Context) error {
			first := fast(c)
			fiscalCtx, cancel := context.WithTimeout(c, 25*time.Second)
			defer cancel()
			_, second := maintenance.documents.Sweep(fiscalCtx, 20)
			return errors.Join(first, second)
		}
		liveModels.housekeep = slow
	}
	go watchPoolSaturation(ctx, logger, db)
	registerHealth(mux, ctx, db)
	metrics := observability.NewHTTPMetrics()
	registerOperations(mux, ctx, db, metrics, mailingAlertMetrics(mailingMaintenance.alerts))
	signals, err := configureAsyncSignals(ctx, db)
	if err != nil {
		logger.Error("async_signal_configuration_unavailable", observability.ErrorAttrs(err)...)
		os.Exit(1)
	}
	var handler http.Handler = dispatchSignals(mux, signals, logger)
	if liveModels != nil {
		liveModels.projector.Handler = mux
		liveModels.projector.PendingOnly = deferredProjections
		if err := registerLiveTasks(mux, liveModels, signals); err != nil {
			logger.Error("live_task_configuration_unavailable", observability.ErrorAttrs(err)...)
			os.Exit(1)
		}
		handler = liveModels.registry.Capture(handler, func(c context.Context) {
			if err := signals.Dispatch(c); err != nil {
				logger.WarnContext(c, "live_initial_dispatch_failed", observability.ErrorAttrs(err)...)
			}
		})
	}
	if projectionWorker {
		handler = projectionWorkerHandler(handler)
	}
	server := newServer(requestLogger(logger, requestDeadline(requestTimeout, hardenRequests(db, handler)), metrics))
	logger.Info("api_started", "address", server.Addr, "version", version, "tracing", observability.Tracer() != nil)
	stopped := make(chan struct{})
	go func() {
		defer close(stopped)
		<-ctx.Done()
		// /health/ready already answers 503 (ctx is done); keep serving during
		// the drain so the balancer stops routing before connections close.
		drainAndShutdown(server, shutdownDrainDelay(), shutdownTimeout, logger)
	}()
	if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		logger.Error("api_stopped", observability.ErrorAttrs(err)...)
		os.Exit(1)
	}
	// ListenAndServe returns as soon as Shutdown starts; wait for in-flight
	// requests before closing the pool and flushing traces.
	<-stopped
	// Stays inside the Cloud Run grace: drain 2 s + shutdown 7 s + flush.
	flushCtx, cancel := context.WithTimeout(context.Background(), 500*time.Millisecond)
	defer cancel()
	_ = shutdownTracing(flushCtx)
}

// The worker replays authorized reads against the private mux. Only task
// handlers and health/metrics are reachable over its network listener.
func projectionWorkerHandler(mux http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/internal/live/publish", "/internal/live/reconcile",
			"/internal/live/reservation-tick", "/internal/live/housekeeping",
			"/internal/operations/metrics", "/health", "/health/live", "/health/ready":
			mux.ServeHTTP(w, r)
		default:
			http.NotFound(w, r)
		}
	})
}

// deliverySweepInterval es cada cuánto se revisan ofertas vencidas a centrales,
// pedidos listos para recoger y despachos de pedidos cancelados. Concierge
// también avanza la cascada cada vez que consulta su bandeja de salida.
const deliverySweepInterval = 20 * time.Second

type deliverySweeper interface{ Sweep(context.Context) error }

// operatorSessionPurgeInterval: las sesiones vencidas de los operadores de las
// centrales se borran como mucho una vez por hora, dentro del mismo barrido.
const operatorSessionPurgeInterval = time.Hour

// deliveryMaintenance agrupa el barrido del despacho y la limpieza de sesiones
// de las centrales. Solo la usa la goroutine del barrido (sin concurrencia).
type deliveryMaintenance struct {
	dispatcher *deliveryapp.Dispatcher
	operators  *deliveryapp.Operators
	lastPurge  time.Time
	documents  *application.Documents
}

func (m *deliveryMaintenance) Sweep(ctx context.Context) error {
	err := m.dispatcher.Sweep(ctx)
	if time.Since(m.lastPurge) < operatorSessionPurgeInterval {
		return err
	}
	if _, purgeErr := m.operators.PurgeSessions(ctx); purgeErr != nil {
		return errors.Join(err, purgeErr)
	}
	m.lastPurge = time.Now()
	return err
}

func sweepDeliveryDispatch(ctx context.Context, logger *slog.Logger, dispatcher deliverySweeper) {
	ticker := time.NewTicker(deliverySweepInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			passCtx, end := observability.StartJob(ctx, "delivery_sweep", "")
			err := dispatcher.Sweep(passCtx)
			end(err)
			if err != nil && ctx.Err() == nil {
				logger.WarnContext(passCtx, "delivery_sweep_failed", observability.ErrorAttrs(err)...)
			}
		}
	}
}

// reservationSweepInterval: cada cuánto se vencen las reservas cuya tolerancia
// de llegada pasó sin que el cliente llegara (quedan «No asistió») y se
// retienen, con su boleta, las garantías de reservas que terminaron sin él.
const reservationSweepInterval = time.Minute

type reservationSweeper interface {
	ExpireOverdue(context.Context) (int, error)
	RetainForfeitedDeposits(context.Context) (int, error)
}

func sweepReservations(ctx context.Context, logger *slog.Logger, reservations reservationSweeper) {
	ticker := time.NewTicker(reservationSweepInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			passCtx, end := observability.StartJob(ctx, "reservation_sweep", "")
			expired, err := reservations.ExpireOverdue(passCtx)
			if err != nil && ctx.Err() == nil {
				logger.WarnContext(passCtx, "reservation_sweep_failed", observability.ErrorAttrs(err)...)
			}
			if expired > 0 {
				logger.InfoContext(passCtx, "reservation_sweep_expired", "expired", expired)
			}
			retained, depositErr := reservations.RetainForfeitedDeposits(passCtx)
			if depositErr != nil && ctx.Err() == nil {
				logger.WarnContext(passCtx, "reservation_deposit_sweep_failed", observability.ErrorAttrs(depositErr)...)
			}
			if retained > 0 {
				logger.InfoContext(passCtx, "reservation_deposits_retained", "retained", retained)
			}
			end(errors.Join(err, depositErr))
		}
	}
}

// payPairingSweepInterval: los códigos de vinculación vencidos de Fudia Pay se
// purgan como mucho una vez por hora; la validez se comprueba en cada canje.
const payPairingSweepInterval = time.Hour

type payPairingSweeper interface {
	Sweep(context.Context, time.Time) (int64, error)
}

func sweepPayPairing(ctx context.Context, logger *slog.Logger, maintenance payPairingSweeper) {
	ticker := time.NewTicker(payPairingSweepInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			passCtx, end := observability.StartJob(ctx, "pay_pairing_sweep", "")
			removed, err := maintenance.Sweep(passCtx, time.Now())
			end(err)
			if err != nil && ctx.Err() == nil {
				logger.WarnContext(passCtx, "pay_pairing_sweep_failed", observability.ErrorAttrs(err)...)
			} else if removed > 0 {
				logger.InfoContext(passCtx, "pay_pairing_sweep_removed", "removed", removed)
			}
		}
	}
}

func newServer(handler http.Handler) *http.Server {
	return &http.Server{Addr: envOrDefault("HTTP_ADDR", ":8080"), Handler: handler, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: responseTimeout, IdleTimeout: 60 * time.Second}
}

// Cancel database work before the socket's write deadline, leaving time to send
// the handler's explicit error response instead of dropping the connection.
// Los bootstrap de Firestore son peticiones finitas con el plazo normal.
func requestDeadline(timeout time.Duration, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/internal/live/") {
			_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(260 * time.Second))
			ctx, cancel := context.WithTimeout(r.Context(), 240*time.Second)
			defer cancel()
			next.ServeHTTP(w, r.WithContext(ctx))
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), timeout)
		defer cancel()
		scoped := r.WithContext(ctx)
		next.ServeHTTP(w, scoped)
		// ServeMux writes the matched template on its request; preserve it for
		// the outer logger without ever recording the concrete capability URL.
		r.Pattern = scoped.Pattern
	})
}

func health(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(healthResponse{Status: "ok", Service: "foods-backend", Version: version})
}

func envOrDefault(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

func requestLogger(logger *slog.Logger, next http.Handler, metrics ...*observability.HTTPMetrics) http.Handler {
	slowAfter := 500 * time.Millisecond
	if raw := os.Getenv("SLOW_REQUEST_MS"); raw != "" {
		if ms, err := strconv.Atoi(raw); err == nil && ms > 0 {
			slowAfter = time.Duration(ms) * time.Millisecond
		}
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		started := time.Now()
		requestID, correlationID := requestIdentifiers(r.Header)
		w.Header().Set("X-Request-ID", requestID)
		if correlationID != requestID {
			w.Header().Set("X-Correlation-ID", correlationID)
		}
		ctx := observability.With(r.Context(), observability.Metadata{RequestID: requestID, CorrelationID: correlationID, Method: r.Method, Path: "http"})
		ctx, endSpan := observability.StartRequest(ctx, r.Header, r.Method)
		ctx, dbWork := observability.WithDatabaseWork(ctx)
		r = r.WithContext(ctx)
		rw := &statusRecorder{ResponseWriter: w, status: 200}
		next.ServeHTTP(rw, r)
		duration := time.Since(started)
		dbQueries, dbElapsed := dbWork.Snapshot()
		endSpan(r.Pattern, rw.status)
		if len(metrics) > 0 && r.URL.Path != "/internal/operations/metrics" {
			metrics[0].Observe(r.Method, safeRequestPath(r), rw.status, duration)
			metrics[0].ObserveDatabase(r.Method, safeRequestPath(r), dbQueries, dbElapsed)
		}
		attrs := []any{
			"request_id", requestID,
			"correlation_id", correlationID,
			"method", r.Method,
			"path", safeRequestPath(r),
			"status", rw.status,
			"duration_ms", duration.Milliseconds(),
			"db_queries", dbQueries, "db_duration_ms", dbElapsed.Milliseconds(),
		}
		meta := observability.From(r.Context())
		if meta.OrganizationID != "" {
			attrs = append(attrs, "organization_id", meta.OrganizationID, "location_id", meta.LocationID)
		}
		if duration >= slowAfter {
			logger.WarnContext(r.Context(), "http_request_slow", attrs...)
			return
		}
		logger.InfoContext(r.Context(), "http_request", attrs...)
	})
}

type statusRecorder struct {
	http.ResponseWriter
	status      int
	wroteHeader bool
}

func (r *statusRecorder) WriteHeader(status int) {
	if status >= 100 && status < 200 {
		r.ResponseWriter.WriteHeader(status)
		return
	}
	if r.wroteHeader {
		return
	}
	r.wroteHeader = true
	r.status = status
	r.ResponseWriter.WriteHeader(status)
}
func (r *statusRecorder) Write(p []byte) (int, error) {
	if !r.wroteHeader {
		r.WriteHeader(http.StatusOK)
	}
	return r.ResponseWriter.Write(p)
}

// Unwrap deja que http.ResponseController llegue al writer real (Flush y plazos
// de escritura del canal en vivo).
func (r *statusRecorder) Unwrap() http.ResponseWriter { return r.ResponseWriter }

func safeRequestPath(r *http.Request) string {
	if r.Pattern != "" {
		return r.Pattern
	}
	switch r.URL.Path {
	case "/health", "/health/live", "/health/ready":
		return r.URL.Path
	}
	return "unmatched"
}

type fiscalSweeper interface {
	Sweep(context.Context, int) (int, error)
}

func sweepFiscalDocuments(ctx context.Context, logger *slog.Logger, documents fiscalSweeper) {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for {
		passCtx, end := observability.StartJob(ctx, "fiscal_sweep", "")
		batchCtx, cancel := context.WithTimeout(passCtx, 25*time.Second)
		count, err := documents.Sweep(batchCtx, 20)
		cancel()
		end(err)
		if err != nil && ctx.Err() == nil {
			logger.WarnContext(passCtx, "fiscal_sweep_failed", observability.ErrorAttrs(err)...)
		}
		if count > 0 {
			logger.InfoContext(passCtx, "fiscal_sweep_processed", "count", count)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func purgeRateLimits(ctx context.Context, logger *slog.Logger, limits interface{ Purge(context.Context) error }) {
	ticker := time.NewTicker(time.Hour)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			passCtx, end := observability.StartJob(ctx, "rate_limit_purge", "")
			purgeCtx, cancel := context.WithTimeout(passCtx, 5*time.Second)
			err := limits.Purge(purgeCtx)
			cancel()
			end(err)
			if err != nil && ctx.Err() == nil {
				logger.WarnContext(passCtx, "rate_limit_purge_failed", observability.ErrorAttrs(err)...)
			}
		}
	}
}
