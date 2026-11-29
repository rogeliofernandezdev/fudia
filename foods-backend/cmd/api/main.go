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
	"syscall"
	"time"

	deliveryapp "github.com/foods-platform/foods-backend/internal/modules/delivery/application"
	"github.com/foods-platform/foods-backend/internal/modules/einvoicing/application"
	paydetectapp "github.com/foods-platform/foods-backend/internal/modules/paydetect/application"
	paydetectpg "github.com/foods-platform/foods-backend/internal/modules/paydetect/infrastructure/postgres"
	"github.com/foods-platform/foods-backend/internal/platform/config"
	"github.com/foods-platform/foods-backend/internal/platform/database"
	"github.com/foods-platform/foods-backend/internal/platform/httpapi"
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
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	slog.SetDefault(logger)
	if err := config.LoadDotEnv(".env"); err != nil {
		logger.Error("configuration_unavailable", "error", err)
		os.Exit(1)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	db, err := database.Open(ctx)
	if err != nil {
		logger.Error("database_unavailable", "error", err)
		os.Exit(1)
	}
	defer db.Close()
	images, closeImages, err := configureProductImages(ctx, db)
	if err != nil {
		logger.Error("image_configuration_unavailable", "error", err)
		os.Exit(1)
	}
	defer closeImages()
	// Canal en vivo: una conexión LISTEN por instancia reparte los avisos de
	// PostgreSQL a las pantallas abiertas por SSE.
	liveHub := realtime.NewHub()
	go realtime.Listen(ctx, db, liveHub, logger)
	api, maintenance, reservations, mailingMaintenance := newAPI(db, images, realtime.Events{Hub: liveHub, Done: ctx.Done()}, configurePayPush(ctx, logger))
	mux := api.Routes()
	go sweepDeliveryDispatch(ctx, logger, maintenance)
	go sweepReservations(ctx, logger, reservations)
	go sweepPayPairing(ctx, logger, paydetectapp.NewMaintenance(paydetectpg.New(db)))
	go watchPoolSaturation(ctx, logger, db)
	go purgeRateLimits(ctx, logger, database.NewRateLimits(db))
	go sweepMailing(ctx, logger, mailingMaintenance.service)
	go evaluateMailingAlerts(ctx, logger, mailingMaintenance.alerts)
	go runRetention(ctx, logger, db)
	registerHealth(mux, ctx, db)
	metrics := observability.NewHTTPMetrics()
	registerOperations(mux, db, metrics, mailingAlertMetrics(mailingMaintenance.alerts))
	go sweepFiscalDocuments(ctx, logger, maintenance.documents)
	server := newServer(requestLogger(logger, requestDeadline(requestTimeout, mux), metrics))
	logger.Info("api_started", "address", server.Addr, "version", version)
	go func() {
		<-ctx.Done()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = server.Shutdown(shutdownCtx)
	}()
	if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		logger.Error("api_stopped", "error", err)
		os.Exit(1)
	}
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
			if err := dispatcher.Sweep(ctx); err != nil && ctx.Err() == nil {
				logger.Warn("delivery_sweep_failed", "error", err)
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
			expired, err := reservations.ExpireOverdue(ctx)
			if err != nil && ctx.Err() == nil {
				logger.Warn("reservation_sweep_failed", "error", err)
			}
			if expired > 0 {
				logger.Info("reservation_sweep_expired", "expired", expired)
			}
			retained, err := reservations.RetainForfeitedDeposits(ctx)
			if err != nil && ctx.Err() == nil {
				logger.Warn("reservation_deposit_sweep_failed", "error", err)
			}
			if retained > 0 {
				logger.Info("reservation_deposits_retained", "retained", retained)
			}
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
			if removed, err := maintenance.Sweep(ctx, time.Now()); err != nil && ctx.Err() == nil {
				logger.Warn("pay_pairing_sweep_failed", "error", err)
			} else if removed > 0 {
				logger.Info("pay_pairing_sweep_removed", "removed", removed)
			}
		}
	}
}

func newServer(handler http.Handler) *http.Server {
	return &http.Server{Addr: envOrDefault("HTTP_ADDR", ":8080"), Handler: handler, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: responseTimeout, IdleTimeout: 60 * time.Second}
}

// Cancel database work before the socket's write deadline, leaving time to send
// the handler's explicit error response instead of dropping the connection.
// El canal en vivo (realtime.Path) queda abierto: no lleva plazo.
func requestDeadline(timeout time.Duration, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == realtime.Path {
			next.ServeHTTP(w, r)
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
		requestID := httpapi.NewCorrelationID()
		w.Header().Set("X-Request-ID", requestID)
		r = r.WithContext(observability.With(r.Context(), observability.Metadata{CorrelationID: requestID, Method: r.Method, Path: "http"}))
		rw := &statusRecorder{ResponseWriter: w, status: 200}
		next.ServeHTTP(rw, r)
		duration := time.Since(started)
		if len(metrics) > 0 && r.URL.Path != "/internal/operations/metrics" {
			metrics[0].Observe(r.Method, safeRequestPath(r), rw.status, duration)
		}
		attrs := []any{
			"request_id", requestID,
			"correlation_id", requestID,
			"method", r.Method,
			"path", safeRequestPath(r),
			"status", rw.status,
			"duration_ms", duration.Milliseconds(),
		}
		meta := observability.From(r.Context())
		if meta.OrganizationID != "" {
			attrs = append(attrs, "organization_id", meta.OrganizationID, "location_id", meta.LocationID)
		}
		if r.URL.Path == realtime.Path {
			logger.Info("http_stream", attrs...)
			return
		}
		if duration >= slowAfter {
			logger.Warn("http_request_slow", attrs...)
			return
		}
		logger.Info("http_request", attrs...)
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
		batchCtx, cancel := context.WithTimeout(ctx, 25*time.Second)
		count, err := documents.Sweep(batchCtx, 20)
		cancel()
		if err != nil && ctx.Err() == nil {
			logger.Warn("fiscal_sweep_failed", observability.ErrorAttrs(err)...)
		}
		if count > 0 {
			logger.Info("fiscal_sweep_processed", "count", count)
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
			purgeCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
			err := limits.Purge(purgeCtx)
			cancel()
			if err != nil && ctx.Err() == nil {
				logger.Warn("rate_limit_purge_failed", observability.ErrorAttrs(err)...)
			}
		}
	}
}
