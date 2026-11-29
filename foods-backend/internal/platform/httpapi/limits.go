package httpapi

import (
	"context"
	"net/http"
	"time"
)

type RateLimiter interface {
	Allow(context.Context, string, int, time.Duration) (bool, error)
}

// AllowRequest returns an explicit retry response and never bypasses a storage
// failure. The bucket must come from verified identity or a normalized login.
func AllowRequest(w http.ResponseWriter, r *http.Request, limiter RateLimiter, bucket string, limit int) bool {
	if limiter == nil {
		return true
	}
	allowed, err := limiter.Allow(r.Context(), bucket, limit, time.Minute)
	if err != nil {
		Fail(w, 503, "rate_limit_unavailable", "No pudimos validar el límite de solicitudes.")
		return false
	}
	if !allowed {
		w.Header().Set("Retry-After", "60")
		Fail(w, 429, "rate_limit_exceeded", "Hay muchas solicitudes. Espera un minuto y vuelve a intentar.")
		return false
	}
	return true
}
