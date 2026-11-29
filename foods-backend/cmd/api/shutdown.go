package main

import (
	"context"
	"log/slog"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/foods-platform/foods-backend/internal/platform/observability"
)

// Cloud Run sends SIGTERM and kills the container 10 seconds later
// (foods-infrastructure/gcp/deploy.mjs does not change that grace period).
// Drain (2 s by default) plus shutdownTimeout must stay under it: readiness
// answers 503 during the drain, then in-flight requests get up to 7 s.
const (
	defaultShutdownDrain = 2 * time.Second
	maxShutdownDrain     = 30 * time.Second
	shutdownTimeout      = 7 * time.Second
)

// shutdownDrainDelay reads SHUTDOWN_DRAIN_SECONDS (0–30). Invalid values fall
// back to the default; 0 disables the drain.
func shutdownDrainDelay() time.Duration {
	raw := strings.TrimSpace(os.Getenv("SHUTDOWN_DRAIN_SECONDS"))
	if raw == "" {
		return defaultShutdownDrain
	}
	seconds, err := strconv.Atoi(raw)
	if err != nil || seconds < 0 || time.Duration(seconds)*time.Second > maxShutdownDrain {
		return defaultShutdownDrain
	}
	return time.Duration(seconds) * time.Second
}

type shutdowner interface{ Shutdown(context.Context) error }

// drainAndShutdown runs after the lifetime context ends: it keeps accepting
// requests for the drain delay (readiness is already 503, so a balancer stops
// routing), then stops accepting and waits up to timeout for in-flight work.
func drainAndShutdown(server shutdowner, drain, timeout time.Duration, logger *slog.Logger) {
	logger.Info("api_draining", "drain_ms", drain.Milliseconds())
	if drain > 0 {
		time.Sleep(drain)
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	if err := server.Shutdown(ctx); err != nil {
		logger.Warn("api_shutdown_incomplete", observability.ErrorAttrs(err)...)
		return
	}
	logger.Info("api_shutdown_complete")
}
