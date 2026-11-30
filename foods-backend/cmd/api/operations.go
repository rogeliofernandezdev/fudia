package main

import (
	"context"
	"crypto/subtle"
	"io"
	"log/slog"
	"net/http"
	"os"
	"strings"
	"time"

	reportapp "github.com/foods-platform/foods-backend/internal/modules/reporting/application"
	reportpg "github.com/foods-platform/foods-backend/internal/modules/reporting/infrastructure/postgres"
	"github.com/foods-platform/foods-backend/internal/platform/httpapi"
	"github.com/foods-platform/foods-backend/internal/platform/observability"
	"github.com/jackc/pgx/v5/pgxpool"
)

func operationsAuth(key func() string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		expected := key()
		// Prometheus cannot sign requests: the key stays a bearer credential,
		// sent as X-Fudia-Operations-Key or Authorization: Bearer, and is
		// compared in constant time.
		provided := r.Header.Get("X-Fudia-Operations-Key")
		if provided == "" {
			if bearer, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer "); ok {
				provided = strings.TrimSpace(bearer)
			}
		}
		if len(expected) < 32 || subtle.ConstantTimeCompare([]byte(expected), []byte(provided)) != 1 {
			httpapi.Fail(w, 401, "unauthenticated", "Credencial operativa inválida.")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func registerOperations(mux *http.ServeMux, lifetime context.Context, db *pgxpool.Pool, metrics *observability.HTTPMetrics, gauges ...func(io.Writer)) {
	reports := reportapp.NewOperationalReports(reportpg.New(db))
	key := func() string { return os.Getenv("FUDIA_OPERATIONS_KEY") }
	mux.Handle("GET /internal/operations/metrics", operationsAuth(key, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
		defer cancel()
		pingCtx, cancelPing := context.WithTimeout(ctx, 2*time.Second)
		dbUp := db.Ping(pingCtx) == nil
		cancelPing()
		values, err := reports.Metrics(ctx)
		if err != nil {
			// Still answer 200: the scrape must report the database as down
			// (fudia_db_up 0) instead of looking like a missing target.
			slog.ErrorContext(ctx, "operational_metrics_failed", observability.ErrorAttrs(err)...)
		}
		w.Header().Set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
		metrics.WritePrometheus(w)
		writeProcessMetrics(w, processState{dbUp: dbUp, ready: dbUp && lifetime.Err() == nil, operationalUp: err == nil})
		writeOperationalMetrics(w, values)
		writePoolMetrics(w, db.Stat())
		for _, gauge := range gauges {
			gauge(w)
		}
	})))
	registerOperationsRepair(mux, db, key)
	mux.Handle("GET /internal/operations/reconciliation", operationsAuth(key, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
		defer cancel()
		items, err := reports.Reconciliation(ctx)
		if err != nil {
			slog.ErrorContext(ctx, "reconciliation_failed", observability.ErrorAttrs(err)...)
			httpapi.Fail(w, 503, "reconciliation_unavailable", "Conciliación no disponible.")
			return
		}
		httpapi.WriteJSON(w, 200, map[string]any{"dryRun": true, "items": items, "limitPerKind": 50})
	})))
}
