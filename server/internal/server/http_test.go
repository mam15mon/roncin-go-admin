package server

import (
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/conf"
	"github.com/roncin/roncin-go-admin/server/internal/platform/requestmeta"
	"github.com/roncin/roncin-go-admin/server/internal/service"
)

func TestHTTPServerSecurityHeaders(t *testing.T) {
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	config := &conf.Server{Http: &conf.Server_HTTP{}}
	services := RegisteredServices{Auth: &service.AuthService{}}
	policy := &biz.SessionPolicy{CookieName: "roncin_session"}
	authDeps := AuthDependencies{AuthUsecase: biz.NewAuthUsecase(nil, policy, nil, logger), SessionPolicy: policy}
	srv := NewHTTPServer(config, requestmeta.ClientIPResolver{}, services, authDeps, nil, nil, logger)

	for _, tt := range []struct {
		path   string
		status int
	}{
		{"/api/v1/auth/me", http.StatusUnauthorized},
		{"/health/live", http.StatusOK},
		{"/", http.StatusOK},
		{"/assets/missing.js", http.StatusNotFound},
	} {
		t.Run(tt.path, func(t *testing.T) {
			response := httptest.NewRecorder()
			srv.ServeHTTP(response, httptest.NewRequest(http.MethodGet, tt.path, nil))
			result := response.Result()
			defer result.Body.Close()
			if result.StatusCode != tt.status {
				t.Fatalf("状态码 = %d，期望 %d", result.StatusCode, tt.status)
			}
			if got := result.Header.Get("X-Content-Type-Options"); got != "nosniff" {
				t.Errorf("X-Content-Type-Options = %q，期望 nosniff", got)
			}
			if got := result.Header.Get("Referrer-Policy"); got != "strict-origin-when-cross-origin" {
				t.Errorf("Referrer-Policy = %q，期望 strict-origin-when-cross-origin", got)
			}
			if got := result.Header.Get("X-Frame-Options"); got != "" {
				t.Errorf("X-Frame-Options = %q，期望允许钉钉工作台内嵌", got)
			}
		})
	}
}
