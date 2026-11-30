package main

import (
	"net/http"

	"github.com/foods-platform/foods-backend/internal/platform/database"
	"github.com/foods-platform/foods-backend/internal/platform/httpapi"
	"github.com/foods-platform/foods-backend/internal/platform/ratelimit"
	"github.com/jackc/pgx/v5/pgxpool"
)

// hardenRequests applies, before routing, the per-IP/per-token budgets of
// public, capability and integration routes and the global body size limit.
// Session routes keep their limit after authentication (identity).
func hardenRequests(db *pgxpool.Pool, next http.Handler) http.Handler {
	edge := ratelimit.NewAggregating(database.NewRateLimits(db))
	return httpapi.EdgeLimits(edge, httpapi.LimitBodies(httpapi.BodyLimitsFromEnv(), next))
}
