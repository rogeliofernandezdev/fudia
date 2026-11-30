package main

import (
	"log/slog"
	"os"
	"strings"

	platformhttp "github.com/foods-platform/foods-backend/internal/platform/httpapi"
)

// clientAddressFromEnv configures how the login limiter derives the client
// address (see platform/httpapi.ClientAddress and docs/07_SECURITY.md):
//
//   - FUDIA_TRUSTED_PROXY_HOPS: proxies that append to X-Forwarded-For in
//     front of the API. 0 (default) uses the TCP peer; Cloud Run uses 1
//     (Google Front End). Read by platformhttp.TrustedProxyHops, the single
//     reader shared with the edge limits (httpapi.EdgeLimits).
//   - FOODS_PROXY_CLIENT_IP_KEY: optional secret shared with the admin BFF so
//     it can pass the browser address; at least 32 characters, never public.
func clientAddressFromEnv() platformhttp.ClientAddress {
	out := platformhttp.ClientAddress{TrustedHops: platformhttp.TrustedProxyHops()}
	if key := strings.TrimSpace(os.Getenv("FOODS_PROXY_CLIENT_IP_KEY")); key != "" {
		if len(key) < 32 {
			slog.Warn("proxy_client_ip_key_ignored", "reason", "the key needs at least 32 characters")
		} else {
			out.ProxyKey = key
		}
	}
	return out
}
