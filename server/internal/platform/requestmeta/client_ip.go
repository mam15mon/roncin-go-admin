package requestmeta

import (
	"fmt"
	"net"
	"net/http"
	"net/netip"
	"strings"
)

// ClientIPResolver 的零值只使用直连地址。
type ClientIPResolver struct {
	trustedProxies []netip.Prefix
}

func NewClientIPResolver(trustedProxies []string) (ClientIPResolver, error) {
	var resolver ClientIPResolver
	for index, value := range trustedProxies {
		if ip, err := netip.ParseAddr(value); err == nil && ip.Zone() == "" {
			ip = ip.Unmap()
			resolver.trustedProxies = append(resolver.trustedProxies, netip.PrefixFrom(ip, ip.BitLen()))
			continue
		}
		prefix, err := netip.ParsePrefix(value)
		if err != nil {
			return ClientIPResolver{}, fmt.Errorf("server.http.trusted_proxies[%d] 必须是有效的 IP 地址或 CIDR", index)
		}
		if prefix.Addr().Is4In6() && prefix.Bits() >= 96 {
			prefix = netip.PrefixFrom(prefix.Addr().Unmap(), prefix.Bits()-96)
		}
		resolver.trustedProxies = append(resolver.trustedProxies, prefix.Masked())
	}
	return resolver, nil
}

func (resolver ClientIPResolver) resolve(request *http.Request) string {
	remote := request.RemoteAddr
	if host, _, err := net.SplitHostPort(remote); err == nil {
		remote = host
	}
	peer, err := netip.ParseAddr(remote)
	if err != nil {
		return remote
	}
	peer = peer.WithZone("").Unmap()
	if !resolver.trusts(peer) {
		return peer.String()
	}

	forwardedFor := request.Header.Values("X-Forwarded-For")
	for i := len(forwardedFor) - 1; i >= 0; i-- {
		hops := strings.Split(forwardedFor[i], ",")
		for j := len(hops) - 1; j >= 0; j-- {
			ip := parseForwardedIP(hops[j])
			if !ip.IsValid() {
				return peer.String()
			}
			if !resolver.trusts(ip) {
				// 信任边界到此为止，左侧由该跳点或更早的客户端控制。
				return ip.String()
			}
		}
	}

	// 仅在没有 X-Forwarded-For 时接受由代理覆盖写入的单个 X-Real-IP。
	if realIP := request.Header.Values("X-Real-IP"); len(forwardedFor) == 0 && len(realIP) == 1 {
		if ip := parseForwardedIP(realIP[0]); ip.IsValid() && !resolver.trusts(ip) {
			return ip.String()
		}
	}
	return peer.String()
}

func (resolver ClientIPResolver) trusts(ip netip.Addr) bool {
	for _, prefix := range resolver.trustedProxies {
		if prefix.Contains(ip) {
			return true
		}
	}
	return false
}

func parseForwardedIP(value string) netip.Addr {
	ip, err := netip.ParseAddr(strings.TrimSpace(value))
	if err != nil || ip.Zone() != "" {
		return netip.Addr{}
	}
	return ip.Unmap()
}
