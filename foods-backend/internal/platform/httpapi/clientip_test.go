package httpapi

import (
	"net/http/httptest"
	"testing"
)

func TestClientAddressIgnoresForwardedForWithoutTrustedHops(t *testing.T) {
	r := httptest.NewRequest("POST", "/v1/auth/login", nil)
	r.RemoteAddr = "203.0.113.7:5100"
	r.Header.Set("X-Forwarded-For", "198.51.100.1")
	if got := (ClientAddress{}).Resolve(r); got != "203.0.113.7" {
		t.Fatalf("spoofable header trusted: %s", got)
	}
}

func TestClientAddressUsesRightMostTrustedHop(t *testing.T) {
	r := httptest.NewRequest("POST", "/v1/auth/login", nil)
	r.RemoteAddr = "169.254.1.1:443"
	// The client forged the first two entries; the Google Front End appended the last.
	r.Header.Add("X-Forwarded-For", "10.0.0.1, 198.51.100.9")
	r.Header.Add("X-Forwarded-For", "203.0.113.50")
	if got := (ClientAddress{TrustedHops: 1}).Resolve(r); got != "203.0.113.50" {
		t.Fatalf("one hop: %s", got)
	}
	if got := (ClientAddress{TrustedHops: 2}).Resolve(r); got != "198.51.100.9" {
		t.Fatalf("two hops: %s", got)
	}
	// Fewer entries than configured hops: fall back to the TCP peer.
	if got := (ClientAddress{TrustedHops: 4}).Resolve(r); got != "169.254.1.1" {
		t.Fatalf("short chain: %s", got)
	}
	r.Header.Set("X-Forwarded-For", "not-an-ip")
	if got := (ClientAddress{TrustedHops: 1}).Resolve(r); got != "169.254.1.1" {
		t.Fatalf("garbage hop: %s", got)
	}
}

func TestClientAddressGroupsIPv6ByPrefix(t *testing.T) {
	a := httptest.NewRequest("POST", "/", nil)
	a.RemoteAddr = "[2001:db8:1:2:aaaa::1]:443"
	b := httptest.NewRequest("POST", "/", nil)
	b.RemoteAddr = "[2001:db8:1:2:bbbb::9]:443"
	if (ClientAddress{}).Resolve(a) != (ClientAddress{}).Resolve(b) || (ClientAddress{}).Resolve(a) != "2001:db8:1:2::/64" {
		t.Fatalf("ipv6 rotation inside one /64 escaped the bucket: %s", (ClientAddress{}).Resolve(a))
	}
	mapped := httptest.NewRequest("POST", "/", nil)
	mapped.RemoteAddr = "[::ffff:203.0.113.4]:80"
	if got := (ClientAddress{}).Resolve(mapped); got != "203.0.113.4" {
		t.Fatalf("mapped ipv4: %s", got)
	}
}

func TestClientAddressProxyHeaderNeedsKey(t *testing.T) {
	key := "0123456789abcdef0123456789abcdef"
	r := httptest.NewRequest("POST", "/", nil)
	r.RemoteAddr = "192.0.2.10:1000"
	r.Header.Set(ProxyClientIPHeader, "203.0.113.99")
	if got := (ClientAddress{ProxyKey: key}).Resolve(r); got != "192.0.2.10" {
		t.Fatalf("header without key trusted: %s", got)
	}
	r.Header.Set(ProxyKeyHeader, "wrong-key-wrong-key-wrong-key-xx")
	if got := (ClientAddress{ProxyKey: key}).Resolve(r); got != "192.0.2.10" {
		t.Fatalf("wrong key trusted: %s", got)
	}
	r.Header.Set(ProxyKeyHeader, key)
	if got := (ClientAddress{ProxyKey: key}).Resolve(r); got != "203.0.113.99" {
		t.Fatalf("vouched address ignored: %s", got)
	}
	if got := (ClientAddress{}).Resolve(r); got != "192.0.2.10" {
		t.Fatalf("header honoured without configured key: %s", got)
	}
}
