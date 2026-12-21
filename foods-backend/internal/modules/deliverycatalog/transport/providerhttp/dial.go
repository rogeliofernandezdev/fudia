package providerhttp

import (
	"context"
	"errors"
	"net"
	"net/netip"
	"time"
)

var sharedAddressSpace = netip.MustParsePrefix("100.64.0.0/10")
var mappedAddressSpace = netip.MustParsePrefix("64:ff9b::/96")
var transitionAddressSpace = netip.MustParsePrefix("2002::/16")

func dialLocalWarigoo(ctx context.Context, network, address string) (net.Conn, error) {
	host, _, err := net.SplitHostPort(address)
	if err != nil || host != "127.0.0.1" {
		return nil, errors.New("local WariGoo destination must be loopback")
	}
	dialer := net.Dialer{Timeout: 4 * time.Second}
	return dialer.DialContext(ctx, network, address)
}

func dialPublic(ctx context.Context, network, hostPort string) (net.Conn, error) {
	host, port, err := net.SplitHostPort(hostPort)
	if err != nil {
		return nil, err
	}
	addresses, err := net.DefaultResolver.LookupNetIP(ctx, "ip", host)
	if err != nil {
		return nil, err
	}
	dialer := net.Dialer{Timeout: 4 * time.Second}
	var dialErr error = errors.New("delivery provider requires a public address")
	for _, resolved := range addresses {
		ip := resolved.Unmap()
		if !ip.IsGlobalUnicast() || ip.IsPrivate() || sharedAddressSpace.Contains(ip) ||
			mappedAddressSpace.Contains(ip) || transitionAddressSpace.Contains(ip) || ip.Zone() != "" {
			continue
		}
		conn, err := dialer.DialContext(ctx, network, net.JoinHostPort(ip.String(), port))
		if err == nil {
			return conn, nil
		}
		dialErr = err
	}
	return nil, dialErr
}
