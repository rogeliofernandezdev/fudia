package main

import (
	"context"
	"net/http"
	"time"

	"github.com/foods-platform/foods-backend/internal/platform/httpapi"
)

type databasePinger interface{ Ping(context.Context) error }

func registerHealth(mux *http.ServeMux, lifetime context.Context, db databasePinger) {
	mux.HandleFunc("GET /health", health)
	mux.HandleFunc("GET /health/live", health)
	mux.HandleFunc("GET /health/ready", readiness(lifetime, db))
}

func readiness(lifetime context.Context, db databasePinger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		select {
		case <-lifetime.Done():
			httpapi.WriteJSON(w, 503, healthResponse{Status: "not_ready", Service: "foods-backend", Version: version})
			return
		default:
		}
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		status, code := "ok", http.StatusOK
		if db.Ping(ctx) != nil {
			status, code = "not_ready", http.StatusServiceUnavailable
		}
		httpapi.WriteJSON(w, code, healthResponse{Status: status, Service: "foods-backend", Version: version})
	}
}
