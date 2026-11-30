package httpapi

import (
	"crypto/subtle"
	"net"
	"net/http"
	"net/netip"
	"strings"
)

// Headers the admin BFF uses to pass the browser address it received. They are
// only honoured with the shared proxy key; anyone can send them otherwise.
const (
	ProxyClientIPHeader = "X-Fudia-Client-IP"
	ProxyKeyHeader      = "X-Fudia-Proxy-Key"
)

// ClientAddress derives the client address used to key rate limits.
//
// X-Forwarded-For is never trusted blindly: every proxy appends the address
// that connected to it, so only the right-most TrustedHops entries were written
// by infrastructure we control and anything further left is client supplied.
// On Cloud Run the Google Front End appends the real client address as the
// right-most entry, so TrustedHops=1 there. With TrustedHops=0 (default) the
// TCP peer (RemoteAddr) is used and the header is ignored.
//
// ProxyKey (optional) lets the admin BFF, which calls the API server-to-server,
// vouch for the browser address in ProxyClientIPHeader. Without the key the
// BFF's own egress address is what the API sees.
type ClientAddress struct {
	TrustedHops int
	ProxyKey    string
}

// Resolve returns a normalized address: IPv4 as is and IPv6 reduced to its /64,
// since a single subscriber usually controls a whole /64. Unparseable values
// fall back to the TCP peer, and an unknown peer to "unknown".
func (c ClientAddress) Resolve(r *http.Request) string {
	if c.ProxyKey != "" {
		if supplied := r.Header.Get(ProxyKeyHeader); supplied != "" && subtle.ConstantTimeCompare([]byte(supplied), []byte(c.ProxyKey)) == 1 {
			if addr, ok := parseAddress(r.Header.Get(ProxyClientIPHeader)); ok {
				return normalize(addr)
			}
		}
	}
	if c.TrustedHops > 0 {
		hops := forwardedFor(r)
		if len(hops) >= c.TrustedHops {
			if addr, ok := parseAddress(hops[len(hops)-c.TrustedHops]); ok {
				return normalize(addr)
			}
		}
	}
	host := r.RemoteAddr
	if h, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
		host = h
	}
	if addr, ok := parseAddress(host); ok {
		return normalize(addr)
	}
	return "unknown"
}

// forwardedFor joins every X-Forwarded-For header in order, as proxies may
// append a new header line instead of extending the existing one.
func forwardedFor(r *http.Request) []string {
	out := []string{}
	for _, line := range r.Header.Values("X-Forwarded-For") {
		for _, part := range strings.Split(line, ",") {
			if part = strings.TrimSpace(part); part != "" {
				out = append(out, part)
			}
		}
	}
	return out
}

func parseAddress(raw string) (netip.Addr, bool) {
	raw = strings.TrimSpace(raw)
	if raw == "" || len(raw) > 64 {
		return netip.Addr{}, false
	}
	if addrPort, err := netip.ParseAddrPort(raw); err == nil {
		return addrPort.Addr(), true
	}
	addr, err := netip.ParseAddr(strings.Trim(raw, "[]"))
	if err != nil {
		return netip.Addr{}, false
	}
	return addr, true
}

func normalize(addr netip.Addr) string {
	addr = addr.Unmap().WithZone("")
	if addr.Is4() {
		return addr.String()
	}
	prefix, err := addr.Prefix(64)
	if err != nil {
		return addr.String()
	}
	return prefix.String()
}
