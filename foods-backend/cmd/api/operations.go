package main

import (
	"context"
	"crypto/subtle"
	"fmt"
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

func registerOperations(mux *http.ServeMux, db *pgxpool.Pool, metrics *observability.HTTPMetrics) {
	reports := reportapp.NewOperationalReports(reportpg.New(db))
	key := func() string { return os.Getenv("FUDIA_OPERATIONS_KEY") }
	mux.Handle("GET /internal/operations/metrics", operationsAuth(key, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
		defer cancel()
		values, err := reports.Metrics(ctx)
		if err != nil {
			slog.ErrorContext(ctx, "operational_metrics_failed", observability.ErrorAttrs(err)...)
			httpapi.Fail(w, 503, "metrics_unavailable", "Métricas no disponibles.")
			return
		}
		w.Header().Set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
		metrics.WritePrometheus(w)
		for _, m := range values {
			if m.Queue != "" {
				fmt.Fprintf(w, "%s{queue=%q} %g\n", m.Name, m.Queue, m.Value)
			} else {
				fmt.Fprintf(w, "%s %g\n", m.Name, m.Value)
			}
		}
		stats := db.Stat()
		fmt.Fprintf(w, "fudia_db_pool_acquired %d\nfudia_db_pool_max %d\nfudia_db_pool_empty_acquires_total %d\n", stats.AcquiredConns(), stats.MaxConns(), stats.EmptyAcquireCount())
	})))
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
