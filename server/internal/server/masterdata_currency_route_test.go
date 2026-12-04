package server

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	khttp "github.com/go-kratos/kratos/v3/transport/http"
	"github.com/google/uuid"
	v1 "github.com/roncin/roncin-go-admin/server/api/masterdata/v1"
	"github.com/roncin/roncin-go-admin/server/internal/access"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/service"
	"google.golang.org/protobuf/encoding/protojson"
)

type currencyRouteRepo struct {
	biz.ReferenceDataRepo
	organizationID uuid.UUID
	actorID        uuid.UUID
}

func (r *currencyRouteRepo) SetCurrencyEnabled(ctx context.Context, organizationID uuid.UUID, code string, enabled bool) (*biz.Currency, error) {
	r.organizationID = organizationID
	if principal, ok := biz.PrincipalFromContext(ctx); ok {
		r.actorID = principal.UserID
	}
	return &biz.Currency{ID: uuid.New(), Code: code, Enabled: enabled}, nil
}

func TestSetCurrencyEnabledHTTPRequiresCurrencyPermission(t *testing.T) {
	for _, kind := range []biz.OrganizationKind{biz.OrganizationKindSystem, biz.OrganizationKindCompany} {
		for _, test := range []struct {
			name        string
			permissions []string
			scope       biz.DataScope
			status      int
		}{
			{"仅登录", nil, biz.DataScopeOrganization, http.StatusForbidden},
			{"仅费用设置", []string{access.FinanceFeeSettingCreate, access.FinanceFeeSettingUpdate}, biz.DataScopeOrganization, http.StatusForbidden},
			{"仅本人范围", []string{access.MasterDataCurrencyUpdate}, biz.DataScopeSelf, http.StatusForbidden},
			{"组织范围币种启停", []string{access.MasterDataCurrencyUpdate}, biz.DataScopeOrganization, http.StatusOK},
		} {
			t.Run(string(kind)+"/"+test.name, func(t *testing.T) {
				id := uuid.New()
				principal := &biz.Principal{
					UserID:            uuid.New(),
					Organization:      biz.Organization{ID: id, Kind: kind},
					OrganizationNodes: []biz.OrganizationScopeNode{{ID: id, Kind: kind}},
					RoleGrants:        []biz.RoleGrant{serverRoleGrant("test", test.scope, test.permissions)},
				}
				policy := &biz.SessionPolicy{CookieName: "sid", TTL: time.Hour}
				authUC := biz.NewAuthUsecase(&middlewareAuthRepoStub{
					session:   &biz.Session{UserID: principal.UserID, OrganizationID: id, ExpiresAt: time.Now().Add(time.Hour)},
					principal: principal,
				}, policy, nil, nil)
				srv := khttp.NewServer(khttp.ErrorEncoder(encodeError), khttp.Middleware(Authorization(authUC, policy, nil, nil, nil), RequiredFieldsValidator()))
				repo := &currencyRouteRepo{}
				v1.RegisterMasterDataServiceHTTPServer(srv, service.NewMasterDataService(nil, nil, biz.NewReferenceDataUsecase(repo), nil))
				request := httptest.NewRequest(http.MethodPut, "/api/v1/reference/currencies/USD/status", strings.NewReader(`{"enabled":false}`))
				request.AddCookie(&http.Cookie{Name: "sid", Value: "test-session"})
				request.Header.Set("Content-Type", "application/json")
				response := httptest.NewRecorder()
				srv.ServeHTTP(response, request)
				if response.Code != test.status {
					t.Fatalf("HTTP = %d，期望 %d，响应 %s", response.Code, test.status, response.Body)
				}
				if test.status != http.StatusOK {
					if repo.organizationID != uuid.Nil {
						t.Fatal("拒绝请求仍然调用了币种仓储")
					}
					return
				}
				if repo.organizationID != id || repo.actorID != principal.UserID {
					t.Fatal("仓储应收到会话提供的工作台和操作者")
				}
				var body v1.SetCurrencyEnabledResponse
				if err := protojson.Unmarshal(response.Body.Bytes(), &body); err != nil {
					t.Fatal(err)
				}
				data := body.GetData()
				if data == nil || data.GetCode() != "USD" || data.Enabled == nil || data.GetEnabled() || data.IsBaseCurrency == nil || data.GetIsBaseCurrency() {
					t.Fatalf("响应没有显式输出两个 false 状态: %s", response.Body)
				}
			})
		}
	}
}
