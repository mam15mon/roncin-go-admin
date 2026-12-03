package server

import (
	"context"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/go-kratos/kratos/v3/transport"
	"github.com/prometheus/client_golang/prometheus/promhttp"
	"github.com/roncin/roncin-go-admin/server/internal/conf"
)

var _ transport.Server = (*MetricsServer)(nil)

// MetricsServer 通过独立监听器提供 Prometheus 指标。
type MetricsServer struct {
	network string
	server  *http.Server
	logger  *slog.Logger
}

func NewMetricsServer(c *conf.Server, logger *slog.Logger) *MetricsServer {
	metrics := c.GetMetrics()
	addr := strings.TrimSpace(metrics.GetAddr())
	if addr == "" {
		return &MetricsServer{}
	}
	network := metrics.GetNetwork()
	if network == "" {
		network = "tcp"
	}
	if logger == nil {
		logger = slog.Default()
	}

	handler := promhttp.Handler()
	return &MetricsServer{
		network: network,
		logger:  logger,
		server: &http.Server{
			Addr:              addr,
			ReadHeaderTimeout: 5 * time.Second,
			ErrorLog:          slog.NewLogLogger(logger.Handler(), slog.LevelError),
			Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path != "/metrics" {
					http.NotFound(w, r)
					return
				}
				if r.Method != http.MethodGet {
					w.Header().Set("Allow", http.MethodGet)
					w.WriteHeader(http.StatusMethodNotAllowed)
					return
				}
				handler.ServeHTTP(w, r)
			}),
		},
	}
}

func (s *MetricsServer) Start(ctx context.Context) error {
	if s.server == nil {
		return nil
	}
	var listenConfig net.ListenConfig
	listener, err := listenConfig.Listen(ctx, s.network, s.server.Addr)
	if err != nil {
		return err
	}
	s.logger.InfoContext(ctx, "Prometheus 指标服务开始监听", slog.String("addr", listener.Addr().String()))
	if err := s.server.Serve(listener); !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

func (s *MetricsServer) Stop(ctx context.Context) error {
	if s.server == nil {
		return nil
	}
	return s.server.Shutdown(ctx)
}
