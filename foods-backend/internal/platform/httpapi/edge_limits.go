package httpapi

import (
	"crypto/sha256"
	"encoding/hex"
	"net"
	"net/http"
	"os"
	"strconv"
	"strings"
)

// EdgeRule is a per-minute budget applied before routing to unauthenticated
// or capability (token in path/header) routes.
type EdgeRule struct {
	Name     string
	PerIP    int
	PerToken int
}

// Per-minute budgets. A restaurant's diners usually share one public IP (NAT),
// so per-IP budgets are generous and per-token budgets protect each QR/link.
var (
	ruleTable       = EdgeRule{Name: "public.table", PerIP: 240, PerToken: 300}
	ruleCourier     = EdgeRule{Name: "public.courier", PerIP: 300, PerToken: 120}
	rulePublic      = EdgeRule{Name: "public.other", PerIP: 240}
	ruleIntegration = EdgeRule{Name: "integrations", PerIP: 3000, PerToken: 300}
	rulePairing     = EdgeRule{Name: "mobile.pair", PerIP: 20}
	ruleDevice      = EdgeRule{Name: "mobile.device", PerIP: 600, PerToken: 120}
	rulePartnerAuth = EdgeRule{Name: "partner.login", PerIP: 20}
)

// conciergeServicePaths are fixed segments under /v1/integrations/concierge/
// that are not table capabilities.
var conciergeServicePaths = map[string]bool{"notices": true, "delivery-messages": true, "delivery-actions": true, "whatsapp": true, "restaurants": true}

// ClassifyEdge returns the rule and the capability token (if any) of a path.
// Session routes (/v1/admin, /v1/platform, /v1/operations) are limited after
// authentication by identity; /v1/auth/login keeps its own limiter.
func ClassifyEdge(r *http.Request) (EdgeRule, string, bool) {
	path := r.URL.Path
	segment := func(prefix string) string {
		rest := strings.TrimPrefix(path, prefix)
		token, _, _ := strings.Cut(rest, "/")
		return token
	}
	switch {
	case strings.HasPrefix(path, "/v1/public/tables/"):
		return ruleTable, segment("/v1/public/tables/"), true
	case strings.HasPrefix(path, "/v1/public/delivery-courier/"):
		return ruleCourier, segment("/v1/public/delivery-courier/"), true
	case strings.HasPrefix(path, "/v1/public/"):
		return rulePublic, "", true
	case strings.HasPrefix(path, "/v1/integrations/"):
		token := ""
		if strings.HasPrefix(path, "/v1/integrations/concierge/") {
			if candidate := segment("/v1/integrations/concierge/"); !conciergeServicePaths[candidate] {
				token = candidate
			}
		}
		return ruleIntegration, token, true
	case path == "/v1/mobile/pair" || strings.HasPrefix(path, "/v1/mobile/pair/"):
		return rulePairing, "", true
	case strings.HasPrefix(path, "/v1/mobile/"):
		return ruleDevice, strings.TrimSpace(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")), true
	case path == "/v1/delivery-partner/auth/login":
		return rulePartnerAuth, "", true
	}
	return EdgeRule{}, "", false
}

// EdgeLimits applies ClassifyEdge budgets keyed by client IP and by the
// SHA-256 of the capability token, answering 429 with Retry-After. Buckets
// never contain raw tokens. FUDIA_EDGE_RATE_LIMITS=off disables it (incident
// switch only).
func EdgeLimits(limiter RateLimiter, next http.Handler) http.Handler {
	if limiter == nil || os.Getenv("FUDIA_EDGE_RATE_LIMITS") == "off" {
		return next
	}
	hops := TrustedProxyHops()
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rule, token, limited := ClassifyEdge(r)
		if !limited {
			next.ServeHTTP(w, r)
			return
		}
		if rule.PerIP > 0 && !AllowRequest(w, r, limiter, "edge:"+rule.Name+":ip:"+ClientIP(r, hops), rule.PerIP) {
			return
		}
		if rule.PerToken > 0 && token != "" {
			digest := sha256.Sum256([]byte(token))
			if !AllowRequest(w, r, limiter, "edge:"+rule.Name+":token:"+hex.EncodeToString(digest[:]), rule.PerToken) {
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

// TrustedProxyHops reads FUDIA_TRUSTED_PROXY_HOPS: how many proxies in front
// of the API append to X-Forwarded-For. Cloud Run alone appends one (default
// 1); add one per external load balancer; 0 uses the socket address (a host
// exposed directly, where the header is attacker-controlled).
func TrustedProxyHops() int {
	if raw := os.Getenv("FUDIA_TRUSTED_PROXY_HOPS"); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n >= 0 && n <= 5 {
			return n
		}
	}
	return 1
}

// ClientIP returns the address added by the outermost trusted proxy: the
// hops-th entry from the right of X-Forwarded-For. Entries to its left are
// client-supplied and ignored.
func ClientIP(r *http.Request, hops int) string {
	if hops > 0 {
		var entries []string
		for _, header := range r.Header.Values("X-Forwarded-For") {
			for _, part := range strings.Split(header, ",") {
				if part = strings.TrimSpace(part); part != "" {
					entries = append(entries, part)
				}
			}
		}
		if len(entries) >= hops {
			if ip := net.ParseIP(entries[len(entries)-hops]); ip != nil {
				return ip.String()
			}
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	return host
}
