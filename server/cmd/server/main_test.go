package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/roncin/roncin-go-admin/server/internal/conf"
)

const dingtalkConfig = `security:
  dingtalk:
    enabled: ${DINGTALK_ENABLED:false}
    corp_id: ${DINGTALK_CORP_ID:}
    client_id: ${DINGTALK_CLIENT_ID:}
    client_secret: ${DINGTALK_CLIENT_SECRET:}
    redirect_uri: ${DINGTALK_REDIRECT_URI:}
`

func TestNewRuntimeConfigUsesDisabledDefault(t *testing.T) {
	unsetEnv(t, "DINGTALK_ENABLED")

	dingtalk := loadDingTalkConfig(t)
	if dingtalk.Enabled {
		t.Fatal("缺少 DINGTALK_ENABLED 时应保持关闭")
	}
}

func TestNewRuntimeConfigResolvesDingTalkEnvironment(t *testing.T) {
	t.Setenv("DINGTALK_ENABLED", "true")
	t.Setenv("DINGTALK_CORP_ID", "ding-test-corp")
	t.Setenv("DINGTALK_CLIENT_ID", "test-client")
	t.Setenv("DINGTALK_CLIENT_SECRET", "test-secret")
	t.Setenv("DINGTALK_REDIRECT_URI", "http://127.0.0.1:8001/user/login/dingtalk/callback")

	dingtalk := loadDingTalkConfig(t)
	if !dingtalk.Enabled {
		t.Fatal("DINGTALK_ENABLED=true 未解析为启用状态")
	}
	if dingtalk.CorpId != "ding-test-corp" || dingtalk.ClientId != "test-client" || dingtalk.ClientSecret != "test-secret" {
		t.Fatal("钉钉环境变量未完整注入")
	}
}

func TestProductionConfigUsesSafeDefaults(t *testing.T) {
	t.Setenv("DATABASE_SOURCE", "postgres://example.invalid/roncin")
	unsetEnv(t, "HTTP_TIMEOUT")
	unsetEnv(t, "GRPC_TIMEOUT")
	c := newRuntimeConfig("../../configs/config.production.yaml")
	t.Cleanup(func() { _ = c.Close() })
	if err := c.Load(); err != nil {
		t.Fatalf("加载生产配置失败: %v", err)
	}
	var bootstrap conf.Bootstrap
	if err := c.Scan(&bootstrap); err != nil {
		t.Fatalf("解析生产配置失败: %v", err)
	}
	if bootstrap.GetData().GetDatabase().GetDebug() {
		t.Fatal("生产配置不得启用数据库调试日志")
	}
	if bootstrap.GetLogging().GetLevel() != "info" {
		t.Fatalf("生产日志级别应默认为 info，实际为 %q", bootstrap.GetLogging().GetLevel())
	}
	if !bootstrap.GetSecurity().GetSession().GetSecure() {
		t.Fatal("生产配置必须启用 Secure 会话 Cookie")
	}
	if bootstrap.GetTelemetry().GetInsecure() {
		t.Fatal("生产配置不得默认使用不安全的 OTLP 连接")
	}
	if got := bootstrap.GetServer().GetHttp().GetTimeout().AsDuration(); got != 30*time.Second {
		t.Fatalf("生产 HTTP 默认超时应为 30 秒，实际为 %s", got)
	}
	if len(bootstrap.GetServer().GetHttp().GetTrustedProxies()) != 0 {
		t.Fatal("生产模板默认不得信任任何代理地址")
	}
	if got := bootstrap.GetServer().GetGrpc().GetTimeout().AsDuration(); got != 30*time.Second {
		t.Fatalf("生产 gRPC 默认超时应为 30 秒，实际为 %s", got)
	}
}

func TestProductionConfigResolvesListenAddresses(t *testing.T) {
	t.Setenv("DATABASE_SOURCE", "postgres://example.invalid/roncin")
	for _, tt := range []struct {
		name                            string
		override                        bool
		httpAddr, grpcAddr, metricsAddr string
	}{
		{name: "默认地址", httpAddr: "0.0.0.0:8000", grpcAddr: "127.0.0.1:9000", metricsAddr: "127.0.0.1:9100"},
		{name: "环境变量覆盖", override: true, httpAddr: "127.0.0.1:8001", grpcAddr: "127.0.0.1:9001", metricsAddr: "127.0.0.1:9101"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			addresses := []struct{ key, want string }{
				{"HTTP_ADDR", tt.httpAddr},
				{"GRPC_ADDR", tt.grpcAddr},
				{"METRICS_ADDR", tt.metricsAddr},
			}
			for _, address := range addresses {
				if tt.override {
					t.Setenv(address.key, address.want)
				} else {
					unsetEnv(t, address.key)
				}
			}
			c := newRuntimeConfig("../../configs/config.production.yaml")
			t.Cleanup(func() { _ = c.Close() })
			if err := c.Load(); err != nil {
				t.Fatalf("加载生产配置失败: %v", err)
			}
			var bootstrap conf.Bootstrap
			if err := c.Scan(&bootstrap); err != nil {
				t.Fatalf("解析生产配置失败: %v", err)
			}
			server := bootstrap.GetServer()
			if got := server.GetHttp().GetAddr(); got != tt.httpAddr {
				t.Errorf("HTTP 地址 = %q，期望 %q", got, tt.httpAddr)
			}
			if got := server.GetGrpc().GetAddr(); got != tt.grpcAddr {
				t.Errorf("gRPC 地址 = %q，期望 %q", got, tt.grpcAddr)
			}
			if got := server.GetMetrics().GetAddr(); got != tt.metricsAddr {
				t.Errorf("指标地址 = %q，期望 %q", got, tt.metricsAddr)
			}
		})
	}
}

func TestInvalidTrustedProxyStopsStartup(t *testing.T) {
	const startupProbe = "RONCIN_TEST_TRUSTED_PROXY_STARTUP"
	if os.Getenv(startupProbe) == "1" {
		main()
		return
	}

	configPath := filepath.Join(t.TempDir(), "config.yaml")
	content := []byte("server:\n  http:\n    trusted_proxies: ['127.0.0.1/32', '127.0.0.1/33']\n")
	if err := os.WriteFile(configPath, content, 0o600); err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command(os.Args[0], "-test.run=^TestInvalidTrustedProxyStopsStartup$", "-conf", configPath)
	cmd.Env = append(os.Environ(), startupProbe+"=1")
	output, err := cmd.CombinedOutput()
	if err == nil || !strings.Contains(string(output), "server.http.trusted_proxies[1] 必须是有效的 IP 地址或 CIDR") {
		t.Fatalf("非法 CIDR 应在初始化时退出，实际错误 %v\n%s", err, output)
	}
}

func TestDevelopmentConfigSupportsExternalIdentityLogin(t *testing.T) {
	t.Setenv("DATABASE_SOURCE", "postgres://example.invalid/roncin")
	c := newRuntimeConfig("../../configs/config.yaml")
	t.Cleanup(func() { _ = c.Close() })
	if err := c.Load(); err != nil {
		t.Fatalf("加载开发配置失败: %v", err)
	}
	var bootstrap conf.Bootstrap
	if err := c.Scan(&bootstrap); err != nil {
		t.Fatalf("解析开发配置失败: %v", err)
	}
	if got := bootstrap.GetServer().GetHttp().GetTimeout().AsDuration(); got != 30*time.Second {
		t.Fatalf("开发 HTTP 超时应允许外部身份认证完成，实际为 %s", got)
	}
	if bootstrap.GetLogging().GetLevel() != "debug" {
		t.Fatalf("开发日志级别应默认为 debug，实际为 %q", bootstrap.GetLogging().GetLevel())
	}
}

func TestDevelopmentConfigResolvesMetricsAddress(t *testing.T) {
	for _, tt := range []struct {
		name string
		env  string
		set  bool
		want string
	}{
		{name: "默认回环地址", want: "127.0.0.1:9100"},
		{name: "自定义地址", env: "127.0.0.1:9200", set: true, want: "127.0.0.1:9200"},
		{name: "显式留空", set: true},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Setenv("DATABASE_SOURCE", "postgres://example.invalid/roncin")
			if tt.set {
				t.Setenv("METRICS_ADDR", tt.env)
			} else {
				unsetEnv(t, "METRICS_ADDR")
			}
			c := newRuntimeConfig("../../configs/config.yaml")
			t.Cleanup(func() { _ = c.Close() })
			if err := c.Load(); err != nil {
				t.Fatalf("加载开发配置失败: %v", err)
			}
			var bootstrap conf.Bootstrap
			if err := c.Scan(&bootstrap); err != nil {
				t.Fatalf("解析开发配置失败: %v", err)
			}
			if got := bootstrap.GetServer().GetMetrics().GetAddr(); got != tt.want {
				t.Fatalf("指标地址 = %q，期望 %q", got, tt.want)
			}
		})
	}
}

func TestParseLogLevel(t *testing.T) {
	tests := []struct {
		value string
		want  string
	}{
		{value: "debug", want: "DEBUG"},
		{value: "info", want: "INFO"},
		{value: "warn", want: "WARN"},
		{value: "error", want: "ERROR"},
	}
	for _, tt := range tests {
		t.Run(tt.value, func(t *testing.T) {
			level, err := parseLogLevel(tt.value)
			if err != nil {
				t.Fatalf("解析日志级别失败: %v", err)
			}
			if level.String() != tt.want {
				t.Fatalf("日志级别 = %q，期望 %q", level.String(), tt.want)
			}
		})
	}
	if _, err := parseLogLevel("verbose"); err == nil {
		t.Fatal("非法日志级别应返回错误")
	}
}

func loadDingTalkConfig(t *testing.T) *conf.Security_DingTalk {
	t.Helper()
	configPath := filepath.Join(t.TempDir(), "config.yaml")
	if err := os.WriteFile(configPath, []byte(dingtalkConfig), 0o600); err != nil {
		t.Fatalf("写入测试配置失败: %v", err)
	}

	c := newRuntimeConfig(configPath)
	t.Cleanup(func() { _ = c.Close() })
	if err := c.Load(); err != nil {
		t.Fatalf("加载测试配置失败: %v", err)
	}

	var bootstrap conf.Bootstrap
	if err := c.Scan(&bootstrap); err != nil {
		t.Fatalf("解析测试配置失败: %v", err)
	}
	return bootstrap.Security.Dingtalk
}

func unsetEnv(t *testing.T, key string) {
	t.Helper()
	value, exists := os.LookupEnv(key)
	if err := os.Unsetenv(key); err != nil {
		t.Fatalf("清理测试环境变量失败: %v", err)
	}
	t.Cleanup(func() {
		if exists {
			_ = os.Setenv(key, value)
			return
		}
		_ = os.Unsetenv(key)
	})
}
