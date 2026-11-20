package server

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-kratos/kratos/v3/middleware"
	"github.com/go-kratos/kratos/v3/transport"
	khttp "github.com/go-kratos/kratos/v3/transport/http"
	"github.com/google/uuid"
	financev1 "github.com/roncin/roncin-go-admin/server/api/finance/v1"
)

type recordingSettlementServiceHTTPServer struct {
	financev1.UnimplementedSettlementServiceServer

	calledMethod     string
	getApplicationID string
	exportCalled     bool
	employeesCalled  bool
	getCalled        bool
}

func (s *recordingSettlementServiceHTTPServer) ExportCommissionApplications(ctx context.Context, req *financev1.ExportCommissionApplicationsRequest) (*financev1.ExportCommissionApplicationsResponse, error) {
	s.calledMethod = "ExportCommissionApplications"
	s.exportCalled = true
	return &financev1.ExportCommissionApplicationsResponse{Success: true}, nil
}

func (s *recordingSettlementServiceHTTPServer) ListCommissionEmployees(ctx context.Context, req *financev1.ListCommissionEmployeesRequest) (*financev1.ListCommissionEmployeesResponse, error) {
	s.calledMethod = "ListCommissionEmployees"
	s.employeesCalled = true
	return &financev1.ListCommissionEmployeesResponse{Success: true}, nil
}

func (s *recordingSettlementServiceHTTPServer) GetCommissionApplication(ctx context.Context, req *financev1.GetCommissionApplicationRequest) (*financev1.GetCommissionApplicationResponse, error) {
	s.calledMethod = "GetCommissionApplication"
	s.getCalled = true
	s.getApplicationID = req.GetId()
	return &financev1.GetCommissionApplicationResponse{Success: true, Data: &financev1.FinanceCommissionApplicationDetail{Application: &financev1.FinanceCommissionApplication{Id: req.GetId()}}}, nil
}

func TestCommissionRouteDispatch(t *testing.T) {
	tests := []struct {
		name              string
		path              string
		expectedMethod    string
		expectedOperation string
		validate          func(t *testing.T, s *recordingSettlementServiceHTTPServer)
	}{
		{
			name:              "静态路由 export 正确分发到 ExportCommissionApplications",
			path:              "/api/v1/finance/commission-applications/export",
			expectedMethod:    "ExportCommissionApplications",
			expectedOperation: financev1.OperationSettlementServiceExportCommissionApplications,
			validate: func(t *testing.T, s *recordingSettlementServiceHTTPServer) {
				if !s.exportCalled {
					t.Fatal("未调用 ExportCommissionApplications")
				}
				if s.getCalled {
					t.Fatalf("静态 export 路由被错误分发至 GetCommissionApplication, id=%q", s.getApplicationID)
				}
			},
		},
		{
			name:              "静态路由 employees 正确分发到 ListCommissionEmployees 而非 GetCommissionApplication",
			path:              "/api/v1/finance/commissions/employees",
			expectedMethod:    "ListCommissionEmployees",
			expectedOperation: financev1.OperationSettlementServiceListCommissionEmployees,
			validate: func(t *testing.T, s *recordingSettlementServiceHTTPServer) {
				if !s.employeesCalled {
					t.Fatal("未调用 ListCommissionEmployees")
				}
				if s.getCalled {
					t.Fatalf("静态 employees 路由被错误分发至 GetCommissionApplication, id=%q", s.getApplicationID)
				}
			},
		},
		{
			name: "正常 UUID 详情路由正确分发到 GetCommissionApplication",
			path: func() string {
				id := uuid.New().String()
				return "/api/v1/finance/commission-applications/" + id
			}(),
			expectedMethod:    "GetCommissionApplication",
			expectedOperation: financev1.OperationSettlementServiceGetCommissionApplication,
			validate: func(t *testing.T, s *recordingSettlementServiceHTTPServer) {
				if !s.getCalled {
					t.Fatal("未调用 GetCommissionApplication")
				}
				if _, err := uuid.Parse(s.getApplicationID); err != nil {
					t.Fatalf("GetCommissionApplication 接收到的 ID 不是有效 UUID: %q", s.getApplicationID)
				}
			},
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			stub := &recordingSettlementServiceHTTPServer{}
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
			financev1.RegisterSettlementServiceHTTPServer(srv, stub)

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
			if tc.validate != nil {
				tc.validate(t, stub)
			}
		})
	}
}
