package server

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/go-kratos/kratos/v3/middleware"
	"github.com/go-kratos/kratos/v3/transport"
	khttp "github.com/go-kratos/kratos/v3/transport/http"
	"github.com/google/uuid"
	orderv1 "github.com/roncin/roncin-go-admin/server/api/order/v1"
	"github.com/roncin/roncin-go-admin/server/internal/access"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/service"
)

type recordingOrderServiceHTTPServer struct {
	orderv1.UnimplementedOrderServiceServer

	calledMethod string
	getOrderID   string
}

func (s *recordingOrderServiceHTTPServer) MatchSeaMasterBillCandidate(context.Context, *orderv1.MatchSeaMasterBillCandidateRequest) (*orderv1.MatchSeaMasterBillCandidateResponse, error) {
	s.calledMethod = "MatchSeaMasterBillCandidate"
	return &orderv1.MatchSeaMasterBillCandidateResponse{Success: true}, nil
}

func (s *recordingOrderServiceHTTPServer) GetOrder(_ context.Context, req *orderv1.GetOrderRequest) (*orderv1.GetOrderResponse, error) {
	s.calledMethod = "GetOrder"
	s.getOrderID = req.GetId()
	return &orderv1.GetOrderResponse{Success: true}, nil
}

func TestSeaMasterBillCandidateRouteDispatch(t *testing.T) {
	tests := []struct {
		name              string
		path              string
		expectedMethod    string
		expectedOperation string
	}{
		{
			name:              "静态候选路由不被订单详情路由吞掉",
			path:              "/api/v1/orders/sea-master-bill-candidate?shipping_line_id=" + uuid.New().String() + "&master_no=COSCO123456",
			expectedMethod:    "MatchSeaMasterBillCandidate",
			expectedOperation: orderv1.OperationOrderServiceMatchSeaMasterBillCandidate,
		},
		{
			name:              "订单详情路由保持正常分发",
			path:              "/api/v1/orders/" + uuid.New().String(),
			expectedMethod:    "GetOrder",
			expectedOperation: orderv1.OperationOrderServiceGetOrder,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			stub := &recordingOrderServiceHTTPServer{}
			var capturedOperation string
			srv := khttp.NewServer(
				khttp.Middleware(func(handler middleware.Handler) middleware.Handler {
					return func(ctx context.Context, req any) (any, error) {
						if tr, ok := transport.FromServerContext(ctx); ok {
							capturedOperation = tr.Operation()
						}
						return handler(ctx, req)
					}
				}),
			)
			orderv1.RegisterOrderServiceHTTPServer(srv, stub)

			req := httptest.NewRequest(http.MethodGet, tc.path, nil)
			rec := httptest.NewRecorder()
			srv.ServeHTTP(rec, req)

			if rec.Code != http.StatusOK {
				t.Fatalf("HTTP 状态码 = %d, 响应: %s", rec.Code, rec.Body.String())
			}
			if stub.calledMethod != tc.expectedMethod {
				t.Fatalf("命中的方法 = %q, 期望 = %q", stub.calledMethod, tc.expectedMethod)
			}
			if capturedOperation != tc.expectedOperation {
				t.Fatalf("命中的 Operation = %q, 期望 = %q", capturedOperation, tc.expectedOperation)
			}
			if tc.expectedMethod == "GetOrder" {
				if _, err := uuid.Parse(stub.getOrderID); err != nil {
					t.Fatalf("GetOrder 接收到的 ID 不是有效 UUID: %q", stub.getOrderID)
				}
			}
		})
	}
}

func TestCreateOrderHTTPDistinguishesInvalidIdentityFromMissingPermission(t *testing.T) {
	const unsupported = "ORDER_BUSINESS_UNSUPPORTED"
	const invalid = "ORDER_INVALID_ARGUMENT"
	const forbidden = "AUTH_PERMISSION_DENIED"
	const se = orderv1.BusinessType_BUSINESS_TYPE_SE
	const export = orderv1.TradeDirection_TRADE_DIRECTION_EXPORT
	const importDirection = orderv1.TradeDirection_TRADE_DIRECTION_IMPORT
	for _, tc := range []struct {
		name      string
		kind      orderv1.BusinessType
		direction orderv1.TradeDirection
		grant     access.OrderOperation
		status    int
		reason    string
		message   string
	}{
		{"陆运未上线", orderv1.BusinessType_BUSINESS_TYPE_LAND, export, access.OrderCreate, 400, unsupported, "陆运（LAND）订单尚未开放"},
		{"铁路未上线", orderv1.BusinessType_BUSINESS_TYPE_RAIL, importDirection, access.OrderCreate, 400, unsupported, "铁路（RAIL）订单尚未开放"},
		{"未知品类", 99, export, access.OrderCreate, 400, invalid, "订单业务类型无效"},
		{"未指定品类", orderv1.BusinessType_BUSINESS_TYPE_UNSPECIFIED, export, access.OrderCreate, 400, invalid, "订单业务类型无效"},
		{"未知方向", se, 99, access.OrderCreate, 400, invalid, "订单贸易方向无效"},
		{"未指定方向", se, orderv1.TradeDirection_TRADE_DIRECTION_UNSPECIFIED, access.OrderCreate, 400, "VALIDATOR", "订单贸易方向无效，请选择出口或进口"},
		{"品类与方向不匹配", se, importDirection, access.OrderCreate, 400, unsupported, "订单业务类型与贸易方向不匹配"},
		{"其他品类的开单权限不能跨用", orderv1.BusinessType_BUSINESS_TYPE_SI, importDirection, access.OrderCreate, 403, forbidden, "无权执行此操作"},
		{"只读用户提交未开放品类", orderv1.BusinessType_BUSINESS_TYPE_LAND, export, access.OrderRead, 403, forbidden, "无权执行此操作"},
		{"只读用户提交未知品类", 99, export, access.OrderRead, 403, forbidden, "无权执行此操作"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			principal := principalWithOrderPermission(access.OrderBusinessSE, tc.grant)
			principal.UserID = uuid.New()
			policy := &biz.SessionPolicy{CookieName: "sid", TTL: time.Hour, SameSite: "lax"}
			auth := biz.NewAuthUsecase(&middlewareAuthRepoStub{
				session:   &biz.Session{UserID: principal.UserID, OrganizationID: principal.Organization.ID, ExpiresAt: time.Now().Add(time.Hour)},
				principal: principal,
			}, policy, nil, nil)
			uc := biz.NewOrderUsecase(nil, nil, nil, nil, nil)
			srv := khttp.NewServer(khttp.ErrorEncoder(encodeError), khttp.Middleware(Authorization(auth, policy, uc, nil, nil), RequiredFieldsValidator()))
			orderv1.RegisterOrderServiceHTTPServer(srv, service.NewOrderService(uc))
			body := fmt.Sprintf(`{"customerId":%q,"businessType":%d,"tradeDirection":%d,"paymentTerm":1}`, uuid.NewString(), tc.kind, tc.direction)
			req := httptest.NewRequest(http.MethodPost, "/api/v1/orders", strings.NewReader(body))
			req.Header.Set("Content-Type", "application/json")
			req.AddCookie(&http.Cookie{Name: policy.CookieName, Value: "test-session"})
			rec := httptest.NewRecorder()
			srv.ServeHTTP(rec, req)
			var got errorEnvelope
			if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
				t.Fatal(err)
			}
			if rec.Code != tc.status || got.Reason != tc.reason || !strings.Contains(got.Message, tc.message) {
				t.Fatalf("期望 %d %s %s，实际为 %d %+v", tc.status, tc.reason, tc.message, rec.Code, got)
			}
		})
	}
}
