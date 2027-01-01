package http

import (
	"encoding/json"
	"github.com/foods-platform/foods-backend/internal/modules/identity/application"
	shared "github.com/foods-platform/foods-backend/internal/platform/httpapi"
	"github.com/foods-platform/foods-backend/internal/platform/idempotency"
	"github.com/foods-platform/foods-backend/internal/platform/livestate"
	"github.com/foods-platform/foods-backend/internal/platform/observability"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"net/http"
	"strings"
)

type Handler struct {
	service       *application.Service
	passwordLinks *application.PasswordLinks
	secureCookie  bool
	limits        shared.RateLimiter
	address       shared.ClientAddress
	// sessionLimits counts authenticated requests; it may pre-aggregate in
	// memory (platform/ratelimit). Falls back to limits.
	sessionLimits shared.RateLimiter
}

// WithSessionRateLimiter sets the limiter of authenticated requests only.
func (h *Handler) WithSessionRateLimiter(limiter shared.RateLimiter) *Handler {
	h.sessionLimits = limiter
	return h
}

// LoginAttemptsPerAddress caps login attempts per client address and minute,
// above the per-account limit so a shared office network still signs in.
const LoginAttemptsPerAddress = 30

func New(service *application.Service, secureCookie bool) *Handler {
	return &Handler{service: service, secureCookie: secureCookie}
}
func (h *Handler) WithRateLimiter(limiter shared.RateLimiter) *Handler { h.limits = limiter; return h }

// WithClientAddress configures how the client address is derived behind proxies.
func (h *Handler) WithClientAddress(address shared.ClientAddress) *Handler {
	h.address = address
	return h
}
func (h *Handler) Login(w http.ResponseWriter, r *http.Request) {
	var in struct{ Email, Password string }
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 16384)).Decode(&in) != nil {
		shared.Fail(w, 400, "invalid_request", "Revisa los datos enviados.")
		return
	}
	if len(in.Email) > 254 || len(in.Password) > 1024 {
		shared.Fail(w, 400, "invalid_request", "Revisa los datos enviados.")
		return
	}
	// Two buckets: per client address (many accounts from one origin) and per
	// account (one account from many origins). Both must allow the attempt.
	if !shared.AllowRequest(w, r, h.limits, "auth.login.ip:"+h.address.Resolve(r), LoginAttemptsPerAddress) {
		return
	}
	if !shared.AllowRequest(w, r, h.limits, "auth.login:"+strings.ToLower(strings.TrimSpace(in.Email)), 10) {
		return
	}
	out, err := h.service.Login(r.Context(), in.Email, in.Password)
	if err != nil {
		shared.WriteError(w, err)
		return
	}
	h.cookie(w, out.Token, out.ExpiresIn)
	shared.WriteJSON(w, 200, map[string]any{"user": map[string]any{"id": out.UserID, "name": out.Name, "platformAdmin": out.PlatformAdmin}, "expiresIn": out.ExpiresIn})
}
func (h *Handler) Logout(w http.ResponseWriter, r *http.Request) {
	token := ""
	if c, err := r.Cookie("foods_session"); err == nil {
		token = c.Value
	}
	if err := h.service.Logout(r.Context(), token); err != nil {
		shared.WriteError(w, err)
		return
	}
	h.cookie(w, "", -1)
	w.WriteHeader(http.StatusNoContent)
}
func (h *Handler) cookie(w http.ResponseWriter, token string, maxAge int) {
	http.SetCookie(w, &http.Cookie{Name: "foods_session", Value: token, Path: "/", HttpOnly: true, Secure: h.secureCookie, SameSite: http.SameSiteLaxMode, MaxAge: maxAge})
}
func (h *Handler) Auth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if livestate.IsReplay(r.Context()) {
			// The projector's composition callback already authenticated the
			// session and installed its current scoped permission snapshot.
			if _, ok := requestscope.From(r.Context()); !ok {
				shared.Fail(w, 401, "unauthenticated", "Inicia sesión para continuar.")
				return
			}
			next.ServeHTTP(w, r)
			return
		}
		token := ""
		if c, err := r.Cookie("foods_session"); err == nil {
			token = c.Value
		}
		if token == "" {
			token = strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		}
		s, access, err := h.service.Authenticate(r.Context(), token)
		if err != nil {
			shared.WriteError(w, err)
			return
		}
		livestate.Admit(r.Context(), s, token)
		limit := 600
		surface := "read"
		if r.Method != "GET" && r.Method != "HEAD" {
			limit = 120
			surface = "write"
		}
		if r.URL.Path == "/v1/admin/events" {
			limit = 30
			surface = "events"
		}
		sessionLimits := h.sessionLimits
		if sessionLimits == nil {
			sessionLimits = h.limits
		}
		if !shared.AllowRequest(w, r, sessionLimits, "session:"+s.OrganizationID+":"+s.UserID+":"+surface, limit) {
			return
		}
		observability.SetScope(r.Context(), s.OrganizationID, s.LocationID)
		ctx := application.WithAccess(requestscope.With(r.Context(), s), s, access)
		if values, supplied := r.Header["Idempotency-Key"]; supplied {
			if len(values) != 1 || !idempotency.ValidKey(values[0]) {
				shared.Fail(w, 400, "invalid_idempotency_key", "Usa una clave de operación de 1 a 160 caracteres ASCII sin espacios.")
				return
			}
			ctx = idempotency.WithKey(ctx, values[0])
		}
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}
func (h *Handler) RequirePermission(permission string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s, ok := shared.Scope(w, r)
		if !ok {
			return
		}
		if err := h.service.Authorize(r.Context(), s, permission); err != nil {
			shared.WriteError(w, err)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (h *Handler) RequireAnyPermission(permissions []string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s, ok := shared.Scope(w, r)
		if !ok {
			return
		}
		if err := h.service.AuthorizeAny(r.Context(), s, permissions...); err != nil {
			shared.WriteError(w, err)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// RequireLocationPermission exige el permiso en el local de la sesión y en el
// local que nombra la ruta (path value `param`). Así una acción sobre otro local
// de la empresa no se autoriza solo con el permiso del local actual.
func (h *Handler) RequireLocationPermission(param, permission string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s, ok := shared.Scope(w, r)
		if !ok {
			return
		}
		if err := h.service.AuthorizeLocation(r.Context(), s, r.PathValue(param), permission); err != nil {
			shared.WriteError(w, err)
			return
		}
		next.ServeHTTP(w, r)
	})
}
