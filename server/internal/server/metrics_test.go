package server

import (
	"context"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/roncin/roncin-go-admin/server/internal/conf"
	"github.com/roncin/roncin-go-admin/server/internal/platform/requestmeta"
	"github.com/roncin/roncin-go-admin/server/internal/service"
)

func TestMetricsServerDisabled(t *testing.T) {
	for _, tt := range []struct {
		name   string
		config *conf.Server
	}{
		{name: "未配置服务"},
		{name: "未配置指标", config: &conf.Server{}},
		{name: "空地址", config: &conf.Server{Metrics: &conf.Server_Metrics{}}},
		{name: "空白地址", config: &conf.Server{Metrics: &conf.Server_Metrics{Addr: " \t "}}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			srv := NewMetricsServer(tt.config, nil)
			if srv.server != nil {
				t.Fatal("指标停用时不应创建 HTTP 服务")
			}
			if err := srv.Start(t.Context()); err != nil {
				t.Fatalf("启动停用的指标服务失败: %v", err)
			}
			if err := srv.Stop(t.Context()); err != nil {
				t.Fatalf("关闭停用的指标服务失败: %v", err)
			}
		})
	}
}

func TestMetricsServerServesAndStops(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	srv := NewMetricsServer(&conf.Server{Metrics: &conf.Server_Metrics{Addr: "127.0.0.1:0"}}, logger)
	t.Cleanup(func() { _ = srv.server.Close() })

	// 通过 net/http 的回调取得系统分配的端口，避免预占再释放端口的竞争。
	ready := make(chan string, 1)
	srv.server.BaseContext = func(listener net.Listener) context.Context {
		ready <- listener.Addr().String()
		return ctx
	}
	stopped := make(chan error, 1)
	go func() { stopped <- srv.Start(ctx) }()

	var addr string
	select {
	case addr = <-ready:
	case err := <-stopped:
		t.Fatalf("指标服务尚未开始监听就退出: %v", err)
	case <-ctx.Done():
		t.Fatal("等待指标服务开始监听超时")
	}

	client := &http.Client{Timeout: 2 * time.Second}
	defer client.CloseIdleConnections()
	for _, tt := range []struct {
		method string
		path   string
		status int
	}{
		{http.MethodGet, "/metrics", http.StatusOK},
		{http.MethodGet, "/health/live", http.StatusNotFound},
		{http.MethodGet, "/metrics/", http.StatusNotFound},
		{http.MethodHead, "/metrics", http.StatusMethodNotAllowed},
		{http.MethodPost, "/metrics", http.StatusMethodNotAllowed},
	} {
		t.Run(tt.method+" "+tt.path, func(t *testing.T) {
			req, err := http.NewRequestWithContext(ctx, tt.method, "http://"+addr+tt.path, nil)
			if err != nil {
				t.Fatal(err)
			}
			resp, err := client.Do(req)
			if err != nil {
				t.Fatal(err)
			}
			defer resp.Body.Close()
			if resp.StatusCode != tt.status {
				t.Fatalf("HTTP 状态码 = %d，期望 %d", resp.StatusCode, tt.status)
			}
			if tt.status == http.StatusOK {
				body, err := io.ReadAll(resp.Body)
				if err != nil {
					t.Fatal(err)
				}
				if !strings.Contains(string(body), "# TYPE go_goroutines gauge") {
					t.Fatal("响应未包含 Prometheus Go 运行时指标")
				}
			}
		})
	}

	if err := srv.Stop(ctx); err != nil {
		t.Fatalf("优雅关闭指标服务失败: %v", err)
	}
	select {
	case err := <-stopped:
		if err != nil {
			t.Fatalf("关闭后 Start 返回错误: %v", err)
		}
	case <-ctx.Done():
		t.Fatal("关闭后 Start 未退出")
	}
}

func TestBusinessHTTPServerDoesNotExposeMetrics(t *testing.T) {
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	srv := NewHTTPServer(
		&conf.Server{Http: &conf.Server_HTTP{}}, requestmeta.ClientIPResolver{},
		nil, // enterpriseResource
		&service.AuthService{},
		nil, // passkey
		nil, // partner
		nil, // admin
		nil, // masterData
		nil, // airExport
		nil, // airWeight
		nil, // order
		nil, // orderLock
		nil, // orderAttachment
		nil, // orderPersonnel
		nil, // backgroundTask
		nil, // orderContainer
		nil, // orderCargoItem
		nil, // shippingDocument
		nil, // seaDocument
		nil, // seaSharedContainer
		nil, // seaOrderChange
		nil, // abnormalCase
		nil, // releasePod
		nil, // exchangeRate
		nil, // feeCatalog
		nil, // orderFee
		nil, // settlement
		nil, // financeReport
		nil, // workbench
		nil, // authUsecase
		nil, // orderUsecase
		nil, // partnerUsecase
		nil, // airUsecase
		nil, // approvalUsecase
		nil, // policy
		nil, // readiness
		logger,
	)
	entry := httptest.NewRecorder()
	srv.ServeHTTP(entry, httptest.NewRequest(http.MethodGet, "/", nil))
	metrics := httptest.NewRecorder()
	srv.ServeHTTP(metrics, httptest.NewRequest(http.MethodGet, "/metrics", nil))

	if metrics.Code != entry.Code || metrics.Header().Get("Content-Type") != entry.Header().Get("Content-Type") || metrics.Body.String() != entry.Body.String() {
		t.Fatal("业务端口的 /metrics 应由前端路由兜底处理")
	}
}
