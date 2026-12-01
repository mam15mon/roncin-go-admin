package requestmeta

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestClientIPResolver(t *testing.T) {
	configured, err := NewClientIPResolver([]string{"127.0.0.1/32", "10.0.0.0/24", "2001:db8:100::2", "::ffff:192.0.2.0/120"})
	if err != nil {
		t.Fatal(err)
	}
	tests := []struct {
		name, peer, want string
		direct           bool
		forwarded, real  []string
	}{
		{name: "默认忽略转发头", peer: "127.0.0.1:8001", direct: true, forwarded: []string{"203.0.113.10"}, real: []string{"198.51.100.1"}, want: "127.0.0.1"},
		{name: "非可信对端忽略转发头", peer: "203.0.113.9:8001", forwarded: []string{"203.0.113.10"}, real: []string{"198.51.100.1"}, want: "203.0.113.9"},
		{name: "忽略左侧伪造地址并优先使用转发链", peer: "127.0.0.1:8001", forwarded: []string{"1.2.3.4, 203.0.113.10"}, real: []string{"198.51.100.1"}, want: "203.0.113.10"},
		{name: "剥离多跳并按顺序处理重复头", peer: "127.0.0.1:8001", forwarded: []string{"1.2.3.4, 203.0.113.10", "10.0.0.3, 2001:db8:100::2"}, want: "203.0.113.10"},
		{name: "忽略边界左侧的非法内容", peer: "127.0.0.1:8001", forwarded: []string{"bad, 203.0.113.10, 10.0.0.3"}, want: "203.0.113.10"},
		{name: "边界前非法内容回退且不读取备用头", peer: "127.0.0.1:8001", forwarded: []string{"203.0.113.10, unknown, 10.0.0.3"}, real: []string{"198.51.100.1"}, want: "127.0.0.1"},
		{name: "空链回退且不读取备用头", peer: "127.0.0.1:8001", forwarded: []string{""}, real: []string{"198.51.100.1"}, want: "127.0.0.1"},
		{name: "仅可信跳点时回退", peer: "127.0.0.1:8001", forwarded: []string{"10.0.0.3, 2001:db8:100::2"}, real: []string{"198.51.100.1"}, want: "127.0.0.1"},
		{name: "无转发链时接受单个 IPv6", peer: "127.0.0.1:8001", real: []string{"2001:db8::0010"}, want: "2001:db8::10"},
		{name: "备用头重复时回退", peer: "127.0.0.1:8001", real: []string{"198.51.100.1", "203.0.113.10"}, want: "127.0.0.1"},
		{name: "备用头带端口时回退", peer: "127.0.0.1:8001", real: []string{"198.51.100.1:100"}, want: "127.0.0.1"},
		{name: "备用头在可信范围内时回退", peer: "127.0.0.1:8001", real: []string{"10.0.0.3"}, want: "127.0.0.1"},
		{name: "IPv6 直连去端口", peer: "[2001:db8::2]:8001", want: "2001:db8::2"},
		{name: "IPv4 映射对端和代理跳点归一", peer: "[::ffff:127.0.0.1]:8001", forwarded: []string{"::ffff:203.0.113.10, 192.0.2.2"}, want: "203.0.113.10"},
		{name: "无法识别直连对端时忽略头", peer: "unix", forwarded: []string{"203.0.113.10"}, want: "unix"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			resolver := configured
			if tt.direct {
				resolver = ClientIPResolver{}
			}
			request := httptest.NewRequest(http.MethodGet, "/", nil)
			request.RemoteAddr = tt.peer
			for _, value := range tt.forwarded {
				request.Header.Add("X-Forwarded-For", value)
			}
			for _, value := range tt.real {
				request.Header.Add("X-Real-IP", value)
			}
			if got := resolver.resolve(request); got != tt.want {
				t.Errorf("客户端 IP = %q，期望 %q", got, tt.want)
			}
		})
	}
}

func TestNewClientIPResolverRejectsInvalidProxies(t *testing.T) {
	for _, invalid := range []string{"127.0.0.1/33", "proxy.local", "127.0.0.1:8000", "fe80::1%eth0", ""} {
		t.Run(invalid, func(t *testing.T) {
			resolver, err := NewClientIPResolver([]string{"127.0.0.1/32", invalid})
			if err == nil || !strings.Contains(err.Error(), "server.http.trusted_proxies[1]") || len(resolver.trustedProxies) != 0 {
				t.Fatalf("非法配置 %q 应拒绝整个列表并返回条目位置，实际错误 %v", invalid, err)
			}
		})
	}
}
