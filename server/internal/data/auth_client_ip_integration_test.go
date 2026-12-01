package data

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/conf"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/auditlog"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/session"
	"github.com/roncin/roncin-go-admin/server/internal/platform/requestmeta"
	"github.com/roncin/roncin-go-admin/server/internal/security/password"
	"github.com/roncin/roncin-go-admin/server/internal/server"
	"github.com/roncin/roncin-go-admin/server/internal/service"
)

type clientIPTestSender struct{}

func (clientIPTestSender) Enabled() bool { return true }
func (clientIPTestSender) SendMessage(context.Context, string, biz.DingTalkMessage) error {
	return fmt.Errorf("未登记的测试号码不应触发钉钉发送")
}

func TestAuthHTTPClientIPRateLimitsAndRecords(t *testing.T) {
	fixture := newAuthOrganizationSwitchFixture(t)
	ctx := context.Background()
	const loginPath = "/api/v1/auth/login"
	const resetPath = "/api/v1/auth/password-reset/code"
	const knownPassword = "client-ip-test-password"
	account := "switch-" + fixture.suffix
	passwordHash, err := password.Hash(knownPassword)
	if err != nil {
		t.Fatal(err)
	}
	if err := fixture.data.db.User.UpdateOneID(fixture.userID).SetPasswordHash(passwordHash).Exec(ctx); err != nil {
		t.Fatal(err)
	}

	policy := &biz.SessionPolicy{CookieName: "roncin_session", TTL: time.Hour, Secure: true, SameSite: "lax"}
	logger := slog.New(slog.DiscardHandler)
	auth := biz.NewAuthUsecase(fixture.repo, policy, nil, logger)
	reset := biz.NewPasswordResetUsecase(NewPasswordResetRepo(fixture.data), clientIPTestSender{})
	authService := service.NewAuthService(auth, policy, reset)

	requestWithIP := func(t *testing.T, handler http.Handler, path, body, remote, forwarded, real string, status int, reason string) {
		t.Helper()
		request := httptest.NewRequest(http.MethodPost, path, strings.NewReader(body))
		request.RemoteAddr = remote
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("X-Forwarded-For", forwarded)
		request.Header.Set("X-Real-IP", real)
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		if response.Code != status {
			t.Fatalf("%s（对端 %s、转发链 %q）返回 %d，期望 %d：%s", path, remote, forwarded, response.Code, status, response.Body.String())
		}
		if reason != "" {
			var envelope struct{ Reason string }
			if err := json.Unmarshal(response.Body.Bytes(), &envelope); err != nil || envelope.Reason != reason {
				t.Fatalf("%s 错误码 = %q，期望 %q，解析错误 %v", path, envelope.Reason, reason, err)
			}
		}
	}

	for _, tt := range []struct {
		name           string
		trustedProxies []string
		proxy          bool
		peer           string
		client         string
		accountPrefix  string
		mobilePrefix   string
	}{
		{name: "默认仅按直连地址限流", peer: "203.0.113.50", client: "203.0.113.50", accountPrefix: "direct", mobilePrefix: "1381000"},
		{name: "可信代理按客户端地址限流", trustedProxies: []string{"127.0.0.1/32"}, proxy: true, peer: "127.0.0.1", client: "203.0.113.10", accountPrefix: "proxy", mobilePrefix: "1382000"},
		{name: "配置代理仍忽略非可信对端的头", trustedProxies: []string{"127.0.0.1/32"}, peer: "203.0.113.60", client: "203.0.113.60", accountPrefix: "untrusted", mobilePrefix: "1383000"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			resolver, err := requestmeta.NewClientIPResolver(tt.trustedProxies)
			if err != nil {
				t.Fatal(err)
			}
			handler := server.NewHTTPServer(&conf.Server{Http: &conf.Server_HTTP{}}, resolver,
				nil, authService, nil, nil, nil, nil, nil, nil, nil, nil,
				nil, nil, nil, nil, nil, nil, nil, nil, nil, nil,
				nil, nil, nil, nil, nil, nil, nil,
				auth, nil, nil, nil, nil, policy, fixture.data, logger)

			for attempt := 1; attempt <= 21; attempt++ {
				remote := fmt.Sprintf("%s:%d", tt.peer, 10000+attempt)
				spoof := fmt.Sprintf("198.51.100.%d", attempt)
				forwarded := spoof
				if tt.proxy {
					forwarded += ", " + tt.client
				}
				if attempt <= 6 {
					body := fmt.Sprintf(`{"username":"%s-%d","password":"bad"}`, tt.accountPrefix, attempt)
					status, reason := http.StatusUnauthorized, "AUTH_INVALID_CREDENTIALS"
					if attempt == 6 {
						status, reason = http.StatusTooManyRequests, "AUTH_LOGIN_RATE_LIMITED"
					}
					requestWithIP(t, handler, loginPath, body, remote, forwarded, spoof, status, reason)
				}
				body := fmt.Sprintf(`{"mobile":"%s%04d"}`, tt.mobilePrefix, attempt)
				status, reason := http.StatusOK, ""
				if attempt == 21 {
					status, reason = http.StatusTooManyRequests, "AUTH_PASSWORD_RESET_COOLDOWN"
				}
				requestWithIP(t, handler, resetPath, body, remote, forwarded, spoof, status, reason)
			}

			failures, err := fixture.data.db.AuditLog.Query().
				Where(auditlog.ActionEQ("auth.login"), auditlog.ResultEQ(auditlog.ResultFailure), auditlog.IPAddressEQ(tt.client)).
				Count(ctx)
			if err != nil || failures != 5 {
				t.Fatalf("来源 %s 的失败登录审计数 = %d，期望 5，查询错误 %v", tt.client, failures, err)
			}
			if !tt.proxy {
				return
			}

			const otherClient = "203.0.113.20"
			remote := tt.peer + ":12000"
			forwarded := "1.2.3.4, " + otherClient
			requestWithIP(t, handler, loginPath, `{"username":"other-client","password":"bad"}`, remote, forwarded, "192.0.2.99", http.StatusUnauthorized, "AUTH_INVALID_CREDENTIALS")
			requestWithIP(t, handler, resetPath, `{"mobile":"13820000001"}`, remote, forwarded, "192.0.2.99", http.StatusTooManyRequests, "AUTH_PASSWORD_RESET_COOLDOWN")
			requestWithIP(t, handler, resetPath, `{"mobile":"13820000022"}`, remote, forwarded, "192.0.2.99", http.StatusOK, "")
			requestWithIP(t, handler, loginPath, fmt.Sprintf(`{"username":%q,"password":%q}`, account, knownPassword), remote, forwarded, "192.0.2.99", http.StatusOK, "")

			stored, err := fixture.data.db.Session.Query().Where(session.UserIDEQ(fixture.userID)).Only(ctx)
			if err != nil {
				t.Fatal(err)
			}
			event, err := fixture.data.db.AuditLog.Query().
				Where(auditlog.ActionEQ("auth.login"), auditlog.ResultEQ(auditlog.ResultSuccess), auditlog.UserIDEQ(fixture.userID)).
				Only(ctx)
			if err != nil {
				t.Fatal(err)
			}
			if stored.IPAddress != otherClient || event.IPAddress != otherClient {
				t.Fatalf("会话和审计 IP = %q、%q，期望 %q", stored.IPAddress, event.IPAddress, otherClient)
			}
		})
	}
}
