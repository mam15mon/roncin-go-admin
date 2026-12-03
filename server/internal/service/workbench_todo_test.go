package service

import (
	"context"
	"encoding/json"
	"reflect"
	"testing"
	"time"

	"github.com/google/uuid"
	v1 "github.com/roncin/roncin-go-admin/server/api/workbench/v1"
	"github.com/roncin/roncin-go-admin/server/internal/access"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/shopspring/decimal"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"
)

type workbenchTodoRepoStub struct {
	biz.WorkbenchRepo
	scope         biz.WorkbenchScope
	filter        biz.WorkbenchTodoFilter
	orderOverview biz.WorkbenchOrderOverview
}

func (s *workbenchTodoRepoStub) GetOverview(_ context.Context, scope biz.WorkbenchScope) (*biz.WorkbenchOverview, error) {
	s.scope = scope
	return &biz.WorkbenchOverview{OrderOverview: s.orderOverview}, nil
}

func (s *workbenchTodoRepoStub) ListMyUnbilledFees(_ context.Context, scope biz.WorkbenchScope, f biz.WorkbenchTodoFilter) (*biz.PagedList[*biz.WorkbenchUnbilledFee], error) {
	s.scope, s.filter = scope, f
	return &biz.PagedList[*biz.WorkbenchUnbilledFee]{Items: []*biz.WorkbenchUnbilledFee{{FeeID: uuid.New(), TotalAmount: decimal.RequireFromString("1200.50"), CreatedAt: time.Date(2026, 10, 1, 0, 0, 0, 0, time.UTC), HasPendingChange: true, BlockedReasons: []string{"待补审"}}}, Total: 1, Page: f.Page, PageSize: f.PageSize}, nil
}
func (s *workbenchTodoRepoStub) ListMyOpenAbnormalCases(_ context.Context, scope biz.WorkbenchScope, f biz.WorkbenchTodoFilter) (*biz.PagedList[*biz.WorkbenchOpenAbnormalCase], error) {
	s.scope, s.filter = scope, f
	return &biz.PagedList[*biz.WorkbenchOpenAbnormalCase]{Items: []*biz.WorkbenchOpenAbnormalCase{{ID: uuid.New(), AbnormalCaseName: "查验", BusinessWriteBlockedReason: "订单已结案"}}, Total: 1, Page: f.Page, PageSize: f.PageSize}, nil
}

func TestWorkbenchTodoServiceScope(t *testing.T) {
	org, user := uuid.New(), uuid.New()
	readSE := access.OrderPermission(access.OrderBusinessSE, access.OrderRead)
	readAE := access.OrderPermission(access.OrderBusinessAE, access.OrderRead)
	feeSE := access.OrderPermission(access.OrderBusinessSE, access.OrderFeeRead)
	abnormalAE := access.OrderPermission(access.OrderBusinessAE, access.OrderAbnormalCaseRead)
	for _, scenario := range []struct {
		name                   string
		permissions            []string
		orders, fees, abnormal []biz.OrderBusinessType
	}{
		{"分品类读取", []string{readSE, readAE, feeSE, abnormalAE}, []biz.OrderBusinessType{biz.OrderBusinessSE, biz.OrderBusinessAE}, []biz.OrderBusinessType{biz.OrderBusinessSE}, []biz.OrderBusinessType{biz.OrderBusinessAE}},
		{"仅审核不能读取费用", []string{readSE, access.OrderPermission(access.OrderBusinessSE, access.OrderLock)}, []biz.OrderBusinessType{biz.OrderBusinessSE}, nil, nil},
		{"缺少订单读取", []string{feeSE, abnormalAE}, nil, nil, nil},
	} {
		t.Run(scenario.name, func(t *testing.T) {
			permissions := map[string]struct{}{}
			for _, key := range scenario.permissions {
				permissions[key] = struct{}{}
			}
			p := &biz.Principal{UserID: user, Organization: biz.Organization{ID: org, Kind: biz.OrganizationKindCompany}, OrganizationNodes: []biz.OrganizationScopeNode{{ID: org, Kind: biz.OrganizationKindCompany}}, RoleGrants: []biz.RoleGrant{{DataScope: biz.DataScopeOrganization, Permissions: permissions}}}
			scope := workbenchScopeFromPrincipal(p)
			if scope.OrganizationID != org || scope.UserID != user || !reflect.DeepEqual(scope.ReadableOrderBusinessTypes, scenario.orders) || !reflect.DeepEqual(scope.ReadableFeeBusinessTypes, scenario.fees) || !reflect.DeepEqual(scope.ReadableAbnormalBusinessTypes, scenario.abnormal) {
				t.Fatalf("读取范围不符: %+v", scope)
			}
		})
	}
	stub := &workbenchTodoRepoStub{}
	service := NewWorkbenchService(biz.NewWorkbenchUsecase(stub), nil)
	ctx := commissionApplicationPrincipalContext(readSE, org)
	fees, err := service.ListMyUnbilledFees(ctx, &v1.ListMyUnbilledFeesRequest{})
	if err != nil || fees.Page != 1 || fees.PageSize != 20 || fees.Data[0].TotalAmount != "1200.50000000" || fees.Data[0].CreatedAt != "2026-10-01T00:00:00Z" || !fees.Data[0].HasPendingChange {
		t.Fatalf("费用默认分页/投影错误: %+v %v", fees, err)
	}
	abnormal, err := service.ListMyOpenAbnormalCases(ctx, &v1.ListMyOpenAbnormalCasesRequest{Page: 2, PageSize: 200})
	if err != nil || abnormal.PageSize != 200 || abnormal.Page != 2 || abnormal.Data[0].AbnormalCaseName != "查验" || abnormal.Data[0].BusinessWriteBlockedReason != "订单已结案" {
		t.Fatalf("异常投影错误: %+v %v", abnormal, err)
	}
	for _, input := range [][2]int32{{-1, 20}, {1, -1}, {1, 201}} {
		if _, err := service.ListMyUnbilledFees(ctx, &v1.ListMyUnbilledFeesRequest{Page: input[0], PageSize: input[1]}); err == nil {
			t.Fatalf("费用分页未拒绝 %v", input)
		}
		if _, err := service.ListMyOpenAbnormalCases(ctx, &v1.ListMyOpenAbnormalCasesRequest{Page: input[0], PageSize: input[1]}); err == nil {
			t.Fatalf("异常分页未拒绝 %v", input)
		}
	}
	if _, err := service.ListMyUnbilledFees(t.Context(), &v1.ListMyUnbilledFeesRequest{}); err == nil {
		t.Fatal("缺失会话未拒绝")
	}
	if _, err := service.ListMyOpenAbnormalCases(t.Context(), &v1.ListMyOpenAbnormalCasesRequest{}); err == nil {
		t.Fatal("缺失会话未拒绝")
	}
}

func TestWorkbenchOverviewScheduleService(t *testing.T) {
	orderID, org := uuid.New(), uuid.New()
	stub := &workbenchTodoRepoStub{}
	service := NewWorkbenchService(biz.NewWorkbenchUsecase(stub), nil)
	ctx := commissionApplicationPrincipalContext(access.OrderPermission(access.OrderBusinessSI, access.OrderRead), org)
	request := &v1.GetWorkbenchOverviewRequest{}
	empty, err := service.GetWorkbenchOverview(ctx, request)
	if err != nil || empty.GetData().GetOrderOverview() == nil {
		t.Fatalf("空态势缺少订单态势字段: %v, %v", empty, err)
	}
	if stub.scope.OrganizationID != org || !reflect.DeepEqual(stub.scope.ReadableOrderBusinessTypes, []biz.OrderBusinessType{biz.OrderBusinessSI}) {
		t.Fatalf("态势读取范围不符: %+v", stub.scope)
	}
	wire, err := protojson.Marshal(empty.GetData())
	if err != nil {
		t.Fatal(err)
	}
	var payload map[string]json.RawMessage
	if err := json.Unmarshal(wire, &payload); err != nil || string(payload["orderOverview"]) != "{}" {
		t.Fatalf("零值态势应序列化为空对象: %s, %v", wire, err)
	}

	stub.orderOverview = biz.WorkbenchOrderOverview{
		ActiveOrderCount: 12, UnlockedOrderCount: 10, UpcomingScheduleCount: 9,
		UpcomingSchedules: []biz.WorkbenchScheduleReminder{{
			OrderID: orderID, OrderNo: "SI-001", BusinessType: "SI", CustomerName: "客户甲",
			FlowStatus: "IMPORT_NOT_STARTED", ScheduleKind: "ETA", ScheduleDate: "2026-12-08", DaysUntil: 7,
		}},
	}
	response, err := service.GetWorkbenchOverview(ctx, request)
	want := &v1.WorkbenchOrderOverview{
		ActiveOrderCount: 12, UnlockedOrderCount: 10, UpcomingScheduleCount: 9,
		UpcomingSchedules: []*v1.WorkbenchScheduleReminder{{
			OrderId: orderID.String(), OrderNo: "SI-001", BusinessType: "SI", CustomerName: "客户甲",
			FlowStatus: "IMPORT_NOT_STARTED", ScheduleKind: "ETA", ScheduleDate: "2026-12-08", DaysUntil: 7,
		}},
	}
	if err != nil || !proto.Equal(response.GetData().GetOrderOverview(), want) {
		t.Fatalf("订单态势或临期航期投影错误: %v, %v", response, err)
	}
}

func TestWorkbenchTodoFourTypeScopeIntersection(t *testing.T) {
	org := uuid.New()
	for _, business := range []biz.OrderBusinessType{biz.OrderBusinessSE, biz.OrderBusinessSI, biz.OrderBusinessAE, biz.OrderBusinessAI} {
		permission := func(op access.OrderOperation) string {
			return access.OrderPermission(access.OrderBusinessType(business), op)
		}
		p := &biz.Principal{UserID: uuid.New(), Organization: biz.Organization{ID: org, Kind: biz.OrganizationKindCompany}, OrganizationNodes: []biz.OrganizationScopeNode{{ID: org, Kind: biz.OrganizationKindCompany}}, RoleGrants: []biz.RoleGrant{{DataScope: biz.DataScopeOrganization, Permissions: map[string]struct{}{permission(access.OrderRead): {}, permission(access.OrderFeeRead): {}, permission(access.OrderAbnormalCaseRead): {}}}}}
		s := workbenchScopeFromPrincipal(p)
		if !reflect.DeepEqual(s.ReadableOrderBusinessTypes, []biz.OrderBusinessType{business}) || !reflect.DeepEqual(s.ReadableFeeBusinessTypes, s.ReadableOrderBusinessTypes) || !reflect.DeepEqual(s.ReadableAbnormalBusinessTypes, s.ReadableOrderBusinessTypes) {
			t.Fatalf("四类本人范围解析错误: %+v", s)
		}
		delete(p.RoleGrants[0].Permissions, permission(access.OrderRead))
		s = workbenchScopeFromPrincipal(p)
		if len(s.ReadableOrderBusinessTypes)+len(s.ReadableFeeBusinessTypes)+len(s.ReadableAbnormalBusinessTypes) != 0 {
			t.Fatal("没有订单读取不能借分类权限")
		}
		p.Organization.Kind = biz.OrganizationKindSystem
		p.OrganizationNodes[0].Kind = biz.OrganizationKindSystem
		p.RoleGrants[0].Permissions[permission(access.OrderRead)] = struct{}{}
		s = workbenchScopeFromPrincipal(p)
		if len(s.ReadableOrderBusinessTypes)+len(s.ReadableFeeBusinessTypes)+len(s.ReadableAbnormalBusinessTypes) != 0 {
			t.Fatal("系统工作台不能读取本人经营待办")
		}
	}
}
