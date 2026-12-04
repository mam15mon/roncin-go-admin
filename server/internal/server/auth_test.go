package server

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"

	financev1 "github.com/roncin/roncin-go-admin/server/api/finance/v1"
	orderv1 "github.com/roncin/roncin-go-admin/server/api/order/v1"
	partnerv1 "github.com/roncin/roncin-go-admin/server/api/partner/v1"
	"github.com/roncin/roncin-go-admin/server/internal/access"
	"github.com/roncin/roncin-go-admin/server/internal/biz"

	"github.com/go-kratos/kratos/v3/transport"
)

type authorizationOrderRepoStub struct {
	biz.OrderRepo
	order     *biz.Order
	findCalls int
	scopes    []biz.OrderOrganizationScope
	getCalls  int
}

type authorizationPartnerRepoStub struct {
	biz.PartnerRepo
	partner   *biz.Partner
	findCalls int
	ids       []uuid.UUID
}

func (s *authorizationPartnerRepoStub) FindAuthorized(_ context.Context, id uuid.UUID, organizationIDs []uuid.UUID) (*biz.Partner, error) {
	s.findCalls++
	s.ids = organizationIDs
	if s.partner != nil && s.partner.ID == id && containsOrganizationID(organizationIDs, s.partner.OrganizationID) {
		return s.partner, nil
	}
	return nil, biz.ErrPartnerNotFound
}

func TestPartnerPermissionWritesClassifiesEveryDeclaredPermission(t *testing.T) {
	tests := map[string]bool{
		access.PartnerRead:                 false,
		access.PartnerExport:               false,
		access.PartnerAccountRead:          false,
		access.PartnerContractRead:         false,
		access.PartnerSettlementRuleRead:   false,
		access.PartnerAttachmentRead:       false,
		access.PartnerShippingPresetRead:   false,
		access.PartnerAuditRead:            false,
		access.PartnerAssignmentOptionRead: false,
		access.PartnerCreate:               true,
		access.PartnerUpdate:               true,
		access.PartnerBlacklist:            true,
		access.PartnerImport:               true,
		access.PartnerAccountCreate:        true,
		access.PartnerAccountUpdate:        true,
		access.PartnerContractCreate:       true,
		access.PartnerContractUpdate:       true,
		access.PartnerSettlementRuleCreate: true,
		access.PartnerSettlementRuleUpdate: true,
		access.PartnerAttachmentRegister:   true,
		access.PartnerShippingPresetCreate: true,
		access.PartnerShippingPresetUpdate: true,
	}
	for permission, wantWritable := range tests {
		writable, known := partnerPermissionWrites(permission)
		if !known || writable != wantWritable {
			t.Errorf("权限 %s 的读写分类 = (%t, %t)，期望 (%t, true)", permission, writable, known, wantWritable)
		}
	}
	if writable, known := partnerPermissionWrites("business.partner.unknown"); known || writable || isPartnerPermission("business.partner.unknown") {
		t.Fatalf("未知合作伙伴权限不得猜测读写或进入组织范围路径，actual writable=%t known=%t", writable, known)
	}
	principal := &biz.Principal{RoleGrants: []biz.RoleGrant{serverRoleGrant("unknown", biz.DataScopeAll, []string{"business.partner.unknown"})}}
	if hasPermission(&partnerv1.ListPartnersRequest{}, principal, accessRule{permission: "business.partner.unknown", scope: biz.DataScopeOrganization}) {
		t.Fatal("未知合作伙伴权限即使意外出现在角色中也必须拒绝")
	}
}

func TestFinanceBillPermissionUsesOnlyMatchingRoleScope(t *testing.T) {
	tianjinID := uuid.New()
	beijingID := uuid.New()
	principal := &biz.Principal{
		Organization:      biz.Organization{Kind: biz.OrganizationKindCompany, ID: tianjinID},
		OrganizationNodes: serverOrganizationNodes(tianjinID, beijingID),
		RoleGrants: []biz.RoleGrant{
			serverRoleGrant("bill-reader", biz.DataScopeOrganization, []string{access.FinanceBillRead}),
			serverRoleGrant("bill-writer", biz.DataScopeAll, []string{access.FinanceBillUpdate}),
		},
	}
	readRule := accessRule{permission: access.FinanceBillRead, scope: biz.DataScopeOrganization}
	updateRule := accessRule{permission: access.FinanceBillUpdate, scope: biz.DataScopeOrganization}
	if !hasPermission(&financev1.ListBillsRequest{}, principal, readRule) || !hasPermission(&financev1.GetBillRequest{}, principal, readRule) {
		t.Fatal("账单 read 所在角色的组织范围应允许列表与详情粗门")
	}
	if !hasPermission(&financev1.UpdateBillRequest{}, principal, updateRule) {
		t.Fatal("账单 update 所在角色范围应允许详情写入粗门")
	}
	readIDs := organizationIDsForPermission(principal, access.FinanceBillRead, false)
	if len(readIDs) != 1 || readIDs[0] != tianjinID {
		t.Fatalf("账单 read 不得借用更新角色的更大范围，actual=%v", readIDs)
	}
	updateIDs := organizationIDsForPermission(principal, access.FinanceBillUpdate, true)
	if len(updateIDs) != 1 || updateIDs[0] != tianjinID {
		t.Fatalf("账单 update 写范围必须收敛到当前公司，actual=%v", updateIDs)
	}
}

func TestScopedFinancePermissionWritesClassifiesAllMigratedPermissions(t *testing.T) {
	tests := map[string]bool{
		access.FinanceFeeRead:            false,
		access.FinanceReportRead:         false,
		access.FinanceBillRead:           false,
		access.FinanceInvoiceRead:        false,
		access.FinanceCashflowRead:       false,
		access.FinanceVerificationRead:   false,
		access.FinanceNettingRead:        false,
		access.FinanceCommissionRead:     false,
		access.FinanceCommissionExport:   false,
		access.FinanceBillCreate:         true,
		access.FinanceBillUpdate:         true,
		access.FinanceInvoiceCreate:      true,
		access.FinanceInvoiceUpdate:      true,
		access.FinanceCashflowCreate:     true,
		access.FinanceCashflowUpdate:     true,
		access.FinanceVerificationCreate: true,
		access.FinanceVerificationDelete: true,
		access.FinanceNettingCreate:      true,
		access.FinanceNettingDelete:      true,
		access.FinanceCommissionManage:   true,
	}
	for permission, wantWritable := range tests {
		writable, known := scopedFinancePermissionWrites(permission)
		if !known || writable != wantWritable {
			t.Errorf("权限 %s 的读写分类 = (%t, %t)，期望 (%t, true)", permission, writable, known, wantWritable)
		}
	}
	const unknownPermission = "system.finance.bill.unknown"
	if writable, known := scopedFinancePermissionWrites(unknownPermission); known || writable {
		t.Fatalf("未知财务权限不得猜测读写，actual writable=%t known=%t", writable, known)
	}
	principal := &biz.Principal{}
	if hasPermission(&financev1.ListBillsRequest{}, principal, accessRule{permission: unknownPermission, scope: biz.DataScopeOrganization}) {
		t.Fatal("未知账单权限即使意外出现在角色中也必须拒绝")
	}
}

func TestUnmigratedFinancePermissionUsesCurrentOrganizationScope(t *testing.T) {
	currentOrganizationID := uuid.New()
	principal := &biz.Principal{
		Organization:      biz.Organization{Kind: biz.OrganizationKindCompany, ID: currentOrganizationID},
		OrganizationNodes: serverOrganizationNodes(currentOrganizationID),
		RoleGrants: []biz.RoleGrant{serverRoleGrant("rate-reader", biz.DataScopeOrganization,
			[]string{access.FinanceExchangeRateRead})},
	}
	rule := accessRule{permission: access.FinanceExchangeRateRead, scope: biz.DataScopeOrganization}
	if isScopedFinancePermission(access.FinanceExchangeRateRead) {
		t.Fatal("未迁移汇率权限不得进入任意授权组织的财务粗门")
	}
	if !hasPermission(&financev1.ListBillsRequest{}, principal, rule) {
		t.Fatal("未迁移汇率权限覆盖当前组织时应沿用通用 HasPermissionInScope")
	}
	principal.RoleGrants[0].DataScope = biz.DataScopeSelf
	if hasPermission(&financev1.ListBillsRequest{}, principal, rule) {
		t.Fatal("未迁移汇率权限的 self 范围不得通过组织级通用粗门")
	}
}

func TestFinanceNettingPermissionResolvesAttachedOrganizationScope(t *testing.T) {
	tianjinID := uuid.New()
	beijingID := uuid.New()
	principal := &biz.Principal{
		Organization: biz.Organization{Kind: biz.OrganizationKindCompany, ID: tianjinID},
		OrganizationNodes: []biz.OrganizationScopeNode{
			{Kind: biz.OrganizationKindCompany, ID: tianjinID},
			{Kind: biz.OrganizationKindCompany, ID: beijingID},
		},
		RoleGrants: []biz.RoleGrant{
			serverRoleGrant("netting-reader", biz.DataScopeOrganizationTree, []string{access.FinanceNettingRead}),
			serverRoleGrant("netting-operator", biz.DataScopeOrganization, []string{access.FinanceNettingCreate, access.FinanceNettingDelete}),
		},
	}
	if !isScopedFinancePermission(access.FinanceNettingRead) {
		t.Fatal("netting read 必须进入按目标组织解析的财务网关路径")
	}
	readRule := accessRule{permission: access.FinanceNettingRead, scope: biz.DataScopeOrganization}
	if !hasPermission(&financev1.ListNettingsRequest{}, principal, readRule) {
		t.Fatal("组织树范围的 netting read 应通过网关并按目标组织解析")
	}
	readIDs := organizationIDsForPermission(principal, access.FinanceNettingRead, false)
	if len(readIDs) != 1 || !containsOrganizationID(readIDs, tianjinID) || containsOrganizationID(readIDs, beijingID) {
		t.Fatalf("netting read 只能解析当前公司范围，actual=%v", readIDs)
	}

	// netting read 的读取范围不得进入任一 netting 写命令的可写目标组织（Service 层按此范围执行写入）。
	for _, permission := range []string{access.FinanceNettingCreate, access.FinanceNettingDelete} {
		writeRule := accessRule{permission: permission, scope: biz.DataScopeOrganization}
		if !hasPermission(&financev1.DeleteNettingRequest{}, principal, writeRule) {
			t.Fatalf("netting 写命令应通过 %s 的网关粗门", permission)
		}
		writeIDs := organizationIDsForPermission(principal, permission, true)
		if containsOrganizationID(writeIDs, beijingID) {
			t.Fatalf("读取角色的组织树范围不得进入 %s 的可写目标组织，actual=%v", permission, writeIDs)
		}
	}

	// 无任何目标组织授权时网关拒绝（403）。
	noGrant := &biz.Principal{
		Organization:      biz.Organization{Kind: biz.OrganizationKindCompany, ID: tianjinID},
		OrganizationNodes: serverOrganizationNodes(tianjinID, beijingID),
	}
	if hasPermission(&financev1.ListNettingsRequest{}, noGrant, readRule) {
		t.Fatal("无目标组织授权的 netting 请求必须在网关拒绝（403）")
	}
}

func TestFinanceBillPermissionDoesNotBorrowOtherDomainScope(t *testing.T) {
	tianjinID := uuid.New()
	beijingID := uuid.New()
	principal := &biz.Principal{
		Organization:      biz.Organization{Kind: biz.OrganizationKindCompany, ID: tianjinID},
		OrganizationNodes: serverOrganizationNodes(tianjinID, beijingID),
		RoleGrants: []biz.RoleGrant{
			serverRoleGrant("bill-reader", biz.DataScopeOrganization, []string{access.FinanceBillRead}),
			serverRoleGrant("partner-reader", biz.DataScopeAll, []string{access.PartnerRead}),
		},
	}
	ids := organizationIDsForPermission(principal, access.FinanceBillRead, false)
	if len(ids) != 1 || ids[0] != tianjinID {
		t.Fatalf("账单权限不得借用往来单位角色的更大范围，actual=%v", ids)
	}
}

func TestRequestPartnerUsesPermissionScopedRepositoryQuery(t *testing.T) {
	tianjinID := uuid.New()
	beijingID := uuid.New()
	partnerID := uuid.New()
	repo := &authorizationPartnerRepoStub{partner: &biz.Partner{ID: partnerID, OrganizationID: beijingID}}
	usecase := biz.NewPartnerUsecase(repo)
	principal := &biz.Principal{
		Organization: biz.Organization{Kind: biz.OrganizationKindCompany, ID: tianjinID},
		OrganizationNodes: []biz.OrganizationScopeNode{
			{Kind: biz.OrganizationKindCompany, ID: tianjinID},
			{Kind: biz.OrganizationKindCompany, ID: beijingID},
		},
		RoleGrants: []biz.RoleGrant{serverRoleGrant("partner-reader", biz.DataScopeOrganizationTree,
			[]string{access.PartnerRead})},
	}

	partner, direct := requestPartner(t.Context(), &partnerv1.GetPartnerRequest{Id: partnerID.String()}, usecase, partnerOrganizationIDs(principal, access.PartnerRead, false))
	if !direct || partner != nil {
		t.Fatalf("组织树权限不得读取其他公司往来单位，actual partner=%#v direct=%v", partner, direct)
	}
	if repo.findCalls != 1 || len(repo.ids) != 1 || repo.ids[0] != tianjinID {
		t.Fatalf("授权查询必须把当前公司范围传入仓储，actual=%v", repo.ids)
	}
}

func TestRequestPartnerRejectsCrossOrganizationWriteOutsideScope(t *testing.T) {
	tianjinID := uuid.New()
	beijingID := uuid.New()
	partner := &biz.Partner{ID: uuid.New(), OrganizationID: beijingID}
	usecase := biz.NewPartnerUsecase(&authorizationPartnerRepoStub{partner: partner})
	principal := &biz.Principal{
		Organization:      biz.Organization{Kind: biz.OrganizationKindCompany, ID: tianjinID},
		OrganizationNodes: serverOrganizationNodes(tianjinID, beijingID),
		RoleGrants: []biz.RoleGrant{serverRoleGrant("partner-editor", biz.DataScopeOrganization,
			[]string{access.PartnerUpdate})},
	}
	resolved, direct := requestPartner(t.Context(), &partnerv1.UpdatePartnerRequest{Id: partner.ID.String()}, usecase, partnerOrganizationIDs(principal, access.PartnerUpdate, true))
	if !direct || resolved != nil {
		t.Fatal("范围外北京往来单位不得通过往来单位更新的授权查询")
	}
}

func TestRequestPartnerDoesNotBorrowOtherRoleScope(t *testing.T) {
	tianjinID := uuid.New()
	beijingID := uuid.New()
	partner := &biz.Partner{ID: uuid.New(), OrganizationID: beijingID}
	usecase := biz.NewPartnerUsecase(&authorizationPartnerRepoStub{partner: partner})
	principal := &biz.Principal{
		Organization:      biz.Organization{Kind: biz.OrganizationKindCompany, ID: tianjinID},
		OrganizationNodes: serverOrganizationNodes(tianjinID, beijingID),
		RoleGrants: []biz.RoleGrant{
			serverRoleGrant("partner-reader", biz.DataScopeOrganization, []string{access.PartnerRead}),
			serverRoleGrant("finance-reader", biz.DataScopeAll, []string{"finance.bill.read"}),
		},
	}
	resolved, direct := requestPartner(t.Context(), &partnerv1.GetPartnerRequest{Id: partner.ID.String()}, usecase, partnerOrganizationIDs(principal, access.PartnerRead, false))
	if !direct || resolved != nil {
		t.Fatal("财务角色的更大范围不得被往来单位 read 权限借用")
	}
}

func TestAuthorizationPartnerResourcesStayInWorkspace(t *testing.T) {
	companyA, companyB, partnerID := uuid.New(), uuid.New(), uuid.New()
	cases := []struct {
		operation, permission string
		request               any
	}{
		{"GetPartner", access.PartnerRead, &partnerv1.GetPartnerRequest{Id: partnerID.String()}},
		{"ListPartnerAccounts", access.PartnerAccountRead, &partnerv1.ListPartnerAccountsRequest{PartnerId: partnerID.String()}},
		{"ListPartnerContracts", access.PartnerContractRead, &partnerv1.ListPartnerContractsRequest{PartnerId: partnerID.String()}},
		{"ListPartnerAttachments", access.PartnerAttachmentRead, &partnerv1.ListPartnerAttachmentsRequest{PartnerId: partnerID.String()}},
		{"ListPartnerAuditLogs", access.PartnerAuditRead, &partnerv1.ListPartnerAuditLogsRequest{PartnerId: partnerID.String()}},
		{"ListPartnerSettlementRules", access.PartnerSettlementRuleRead, &partnerv1.ListPartnerSettlementRulesRequest{PartnerId: partnerID.String()}},
		{"ListPartnerShippingPresets", access.PartnerShippingPresetRead, &partnerv1.ListPartnerShippingPresetsRequest{PartnerId: partnerID.String()}},
	}
	for _, test := range cases {
		for _, target := range []uuid.UUID{companyA, companyB} {
			t.Run(test.operation+"/"+target.String(), func(t *testing.T) {
				principal := &biz.Principal{Organization: biz.Organization{ID: companyA, Kind: biz.OrganizationKindCompany}, OrganizationNodes: serverOrganizationNodes(companyA, companyB), RoleGrants: []biz.RoleGrant{serverRoleGrant("当前公司角色", biz.DataScopeAll, []string{test.permission})}}
				policy := &biz.SessionPolicy{CookieName: "sid", TTL: time.Hour, SameSite: "lax"}
				authUsecase := biz.NewAuthUsecase(&middlewareAuthRepoStub{session: &biz.Session{TokenHash: "valid", UserID: uuid.New(), OrganizationID: companyA, ExpiresAt: time.Now().Add(time.Hour)}, principal: principal}, policy, nil, nil)
				partnerUsecase := biz.NewPartnerUsecase(&authorizationPartnerRepoStub{partner: &biz.Partner{ID: partnerID, OrganizationID: target}})
				called := false
				ctx := transport.NewServerContext(t.Context(), &middlewareTransport{operation: "/partner.v1.PartnerService/" + test.operation, cookie: "sid=valid"})
				_, err := Authorization(authUsecase, policy, nil, partnerUsecase, nil)(func(ctx context.Context, _ any) (any, error) {
					called = true
					effective, requireErr := biz.RequirePrincipal(ctx)
					if requireErr != nil {
						return nil, requireErr
					}
					if effective != principal || effective.Organization.ID != companyA {
						t.Fatal("伙伴资源不得重定位会话公司")
					}
					return nil, nil
				})(ctx, test.request)
				if target == companyA {
					if err != nil || !called {
						t.Fatalf("当前公司资源应允许访问: %v, called=%v", err, called)
					}
				} else if err != biz.ErrPermissionDenied || called {
					t.Fatalf("外公司资源必须拒绝: %v, called=%v", err, called)
				}
			})
		}
	}
}

func (s *authorizationOrderRepoStub) FindAuthorized(_ context.Context, _ uuid.UUID, scopes []biz.OrderOrganizationScope) (*biz.Order, error) {
	s.findCalls++
	s.scopes = scopes
	return s.order, nil
}

func (s *authorizationOrderRepoStub) Get(context.Context, uuid.UUID, uuid.UUID) (*biz.Order, error) {
	s.getCalls++
	return nil, biz.ErrOrderNotFound
}

func TestHasPermissionAllowsUnfilteredOrderListWithAnyReadableBusinessType(t *testing.T) {
	principal := principalWithOrderPermission(access.OrderBusinessSE, access.OrderRead)
	rule := accessRule{orderOperation: access.OrderRead, scope: biz.DataScopeOrganization}

	if !hasPermission(&orderv1.ListOrdersRequest{}, principal, rule) {
		t.Fatal("拥有海运出口订单读取权限时，未指定业务类型的订单列表应允许访问")
	}
}

func TestHasPermissionChecksFilteredOrderListBusinessType(t *testing.T) {
	principal := principalWithOrderPermission(access.OrderBusinessSE, access.OrderRead)
	rule := accessRule{orderOperation: access.OrderRead, scope: biz.DataScopeOrganization}
	se := orderv1.BusinessType_BUSINESS_TYPE_SE
	si := orderv1.BusinessType_BUSINESS_TYPE_SI

	if !hasPermission(&orderv1.ListOrdersRequest{BusinessType: &se}, principal, rule) {
		t.Fatal("拥有海运出口订单读取权限时，应允许筛选海运出口订单")
	}
	if hasPermission(&orderv1.ListOrdersRequest{BusinessType: &si}, principal, rule) {
		t.Fatal("仅拥有海运出口订单读取权限时，不应允许筛选海运进口订单")
	}
}

func TestHasPermissionRejectsUnfilteredOrderListWithoutReadPermission(t *testing.T) {
	principal := principalWithOrderPermission(access.OrderBusinessSE, access.OrderCreate)
	rule := accessRule{orderOperation: access.OrderRead, scope: biz.DataScopeOrganization}

	if hasPermission(&orderv1.ListOrdersRequest{}, principal, rule) {
		t.Fatal("没有任何订单读取权限时，未指定业务类型的订单列表应拒绝访问")
	}
}

func TestHasAnyOrderPermissionExcludesLandAndRail(t *testing.T) {
	for _, businessType := range []access.OrderBusinessType{access.OrderBusinessLand, access.OrderBusinessRail} {
		principal := principalWithOrderPermission(businessType, access.OrderRead)
		if hasAnyOrderPermission(principal, access.OrderRead, false) {
			t.Fatalf("当前订单业务范围不得包含未上线品类 %s", businessType)
		}
	}
}

func TestOrderOperationWritesClassifiesEveryDeclaredOperation(t *testing.T) {
	tests := map[access.OrderOperation]bool{
		access.OrderRead:                 false,
		access.OrderCreate:               true,
		access.OrderUpdate:               true,
		access.OrderDelete:               true,
		access.OrderTransition:           true,
		access.OrderAttachmentRead:       false,
		access.OrderAttachmentRegister:   true,
		access.OrderPersonnelRead:        false,
		access.OrderContainerRead:        false,
		access.OrderContainerCreate:      true,
		access.OrderContainerUpdate:      true,
		access.OrderContainerDelete:      true,
		access.OrderCargoItemRead:        false,
		access.OrderCargoItemCreate:      true,
		access.OrderCargoItemUpdate:      true,
		access.OrderCargoItemDelete:      true,
		access.OrderAbnormalCaseRead:     false,
		access.OrderAbnormalCaseCreate:   true,
		access.OrderAbnormalCaseResolve:  true,
		access.OrderAbnormalCaseDelete:   true,
		access.OrderReleasePodRead:       false,
		access.OrderReleasePodCreate:     true,
		access.OrderReleasePodUpdate:     true,
		access.OrderReleasePodTransition: true,
		access.OrderReleasePodDelete:     true,
		access.OrderFeeRead:              false,
		access.OrderFeeCreate:            true,
		access.OrderFeeUpdate:            true,
		access.OrderFeeDelete:            true,
		access.OrderSplit:                true,
		access.OrderReassign:             true,
		access.OrderTransportUpdate:      true,
		access.OrderLock:                 true,
		access.OrderAmend:                true,
		access.OrderVoid:                 true,
		access.OrderSwitch:               true,
	}
	for operation, want := range tests {
		if got := orderOperationWrites(operation); got != want {
			t.Errorf("%s writable = %t, want %t", operation, got, want)
		}
	}
}

func TestCheckOrderReferenceRequiresCreateScopeInCurrentOrganization(t *testing.T) {
	currentOrganizationID := uuid.New()
	otherOrganizationID := uuid.New()
	principal := &biz.Principal{
		Organization:      biz.Organization{Kind: biz.OrganizationKindCompany, ID: currentOrganizationID},
		OrganizationNodes: serverOrganizationNodes(currentOrganizationID, otherOrganizationID),
		RoleGrants: []biz.RoleGrant{serverRoleGrant("reader", biz.DataScopeAll,
			[]string{access.OrderPermission(access.OrderBusinessSE, access.OrderRead)})},
	}
	rule := accessRule{orderOperation: access.OrderCreate, scope: biz.DataScopeOrganization}
	if hasPermission(&orderv1.CheckOrderReferenceRequest{}, principal, rule) {
		t.Fatal("仅拥有更大读取范围不得检查当前组织的订单编号")
	}

	principal.RoleGrants[0].Permissions[access.OrderPermission(access.OrderBusinessSE, access.OrderCreate)] = struct{}{}
	if !hasPermission(&orderv1.CheckOrderReferenceRequest{}, principal, rule) {
		t.Fatal("当前组织的订单创建权限应允许检查订单编号")
	}
}

func TestMatchSeaMasterBillCandidateUsesActualBusinessReadScope(t *testing.T) {
	rule := accessRule{orderOperation: access.OrderRead, scope: biz.DataScopeOrganization}
	for _, requested := range []string{"SE", "SI", "", "AE", "AI"} {
		for _, granted := range []access.OrderBusinessType{access.OrderBusinessSE, access.OrderBusinessSI} {
			request := &orderv1.MatchSeaMasterBillCandidateRequest{BusinessType: requested}
			allowed := hasPermission(request, principalWithOrderPermission(granted, access.OrderRead), rule)
			if allowed != (requested == string(granted)) {
				t.Fatalf("候选身份=%s 授权=%s 放行=%v", requested, granted, allowed)
			}
		}
	}
}

func TestOrderBusinessTypeMappingsCoverAllTypes(t *testing.T) {
	cases := []struct {
		api    orderv1.BusinessType
		access access.OrderBusinessType
	}{
		{api: orderv1.BusinessType_BUSINESS_TYPE_SE, access: access.OrderBusinessSE},
		{api: orderv1.BusinessType_BUSINESS_TYPE_SI, access: access.OrderBusinessSI},
		{api: orderv1.BusinessType_BUSINESS_TYPE_AE, access: access.OrderBusinessAE},
		{api: orderv1.BusinessType_BUSINESS_TYPE_AI, access: access.OrderBusinessAI},
		{api: orderv1.BusinessType_BUSINESS_TYPE_LAND, access: access.OrderBusinessLand},
		{api: orderv1.BusinessType_BUSINESS_TYPE_RAIL, access: access.OrderBusinessRail},
	}
	for _, tc := range cases {
		gotAPI, ok := orderBusinessTypeFromAPI(tc.api)
		if !ok || gotAPI != tc.access {
			t.Errorf("API 业务类型 %s 映射 = %q, %v，期望 %q, true", tc.api, gotAPI, ok, tc.access)
		}
	}
	if _, ok := orderBusinessTypeFromAPI(orderv1.BusinessType_BUSINESS_TYPE_UNSPECIFIED); ok {
		t.Fatal("未指定 API 业务类型不得通过鉴权映射")
	}
}

func TestHasPermissionKeepsOrderBusinessTypesIsolated(t *testing.T) {
	principal := principalWithOrderPermission(access.OrderBusinessSE, access.OrderLock)
	rule := accessRule{orderOperation: access.OrderLock, scope: biz.DataScopeOrganization}
	for _, businessType := range []orderv1.BusinessType{
		orderv1.BusinessType_BUSINESS_TYPE_SI,
		orderv1.BusinessType_BUSINESS_TYPE_AE,
		orderv1.BusinessType_BUSINESS_TYPE_AI,
		orderv1.BusinessType_BUSINESS_TYPE_LAND,
		orderv1.BusinessType_BUSINESS_TYPE_RAIL,
	} {
		if hasPermission(&orderv1.CreateOrderRequest{BusinessType: businessType}, principal, rule) {
			t.Fatalf("仅持有 SE 锁权限时不应通过 %s 锁权限检查", businessType)
		}
	}
}

func TestRequestOrderUsesPermissionScopedRepositoryQuery(t *testing.T) {
	organizationID := uuid.New()
	orderID := uuid.New()
	repo := &authorizationOrderRepoStub{order: &biz.Order{
		ID:             orderID,
		OrganizationID: organizationID,
		BusinessType:   biz.OrderBusinessSE,
	}}
	usecase := biz.NewOrderUsecase(repo, nil, nil, newReminderModeCreditControl(), nil)

	principal := principalWithOrderPermission(access.OrderBusinessSE, access.OrderRead)
	principal.Organization = biz.Organization{Kind: biz.OrganizationKindCompany, ID: organizationID}
	principal.OrganizationNodes = serverOrganizationNodes(organizationID)
	order, direct := requestOrder(t.Context(), &orderv1.GetOrderRequest{Id: orderID.String()}, usecase, orderOrganizationScopes(principal, access.OrderRead, false))
	if !direct || order == nil || order.ID != orderID {
		t.Fatalf("授权查询应定位订单，actual order=%#v direct=%v", order, direct)
	}
	if repo.findCalls != 1 || repo.getCalls != 0 {
		t.Fatalf("鉴权应仅查询带权限范围的订单基础数据，实际 FindAuthorized=%d Get=%d", repo.findCalls, repo.getCalls)
	}
	if len(repo.scopes) != 1 || repo.scopes[0].BusinessType != biz.OrderBusinessSE || len(repo.scopes[0].OrganizationIDs) != 1 || repo.scopes[0].OrganizationIDs[0] != organizationID {
		t.Fatalf("鉴权查询范围 = %#v", repo.scopes)
	}
}

func TestImportHandlingRequestsRequireMatchingOrderScope(t *testing.T) {
	organizationID, orderID := uuid.New(), uuid.New()
	usecase := biz.NewOrderUsecase(&anchorAwareOrderRepoStub{order: &biz.Order{
		ID: orderID, OrganizationID: organizationID, BusinessType: biz.OrderBusinessSI,
	}}, nil, nil, nil, nil)
	for _, test := range []struct {
		method    string
		request   any
		operation access.OrderOperation
	}{
		{"GetImportHandling", &orderv1.GetImportHandlingRequest{OrderId: orderID.String()}, access.OrderRead},
		{"SaveImportHandling", &orderv1.SaveImportHandlingRequest{OrderId: orderID.String()}, access.OrderUpdate},
		{"ListImportHandlingEvents", &orderv1.ListImportHandlingEventsRequest{OrderId: orderID.String()}, access.OrderRead},
	} {
		t.Run(test.method, func(t *testing.T) {
			rule := operationAccessRules["/order.v1.OrderService/"+test.method]
			if rule.mode != accessModeOrderPermission || rule.orderOperation != test.operation {
				t.Fatalf("进口服务未绑定真实订单权限: %+v", rule)
			}
			for _, scope := range []struct {
				name         string
				businessType access.OrderBusinessType
				companyID    uuid.UUID
				allowed      bool
			}{
				{"本公司进口权限", access.OrderBusinessSI, organizationID, true},
				{"不能借出口权限", access.OrderBusinessSE, organizationID, false},
				{"不能跨公司", access.OrderBusinessSI, uuid.New(), false},
			} {
				t.Run(scope.name, func(t *testing.T) {
					principal := principalWithOrderPermission(scope.businessType, test.operation)
					principal.Organization.ID = scope.companyID
					principal.OrganizationNodes = serverOrganizationNodes(scope.companyID)
					order, direct := requestOrder(t.Context(), test.request, usecase, orderOrganizationScopes(principal, rule.orderOperation, orderOperationWrites(rule.orderOperation)))
					if !direct || (order != nil) != scope.allowed {
						t.Fatalf("进口服务资源范围错误: direct=%v order=%+v", direct, order)
					}
				})
			}
		})
	}
}

func TestAuthorizeOrderDraftDelete(t *testing.T) {
	company, other, orderID := uuid.New(), uuid.New(), uuid.New()
	rule := operationAccessRules[orderv1.OperationOrderServiceDeleteOrder]
	if rule.mode != accessModeOrderPermission || rule.orderOperation != access.OrderDelete || rule.scope != biz.DataScopeOrganization {
		t.Fatalf("删除必须由订单品类及公司范围授权: %+v", rule)
	}
	for _, tc := range []struct {
		name      string
		business  access.OrderBusinessType
		operation access.OrderOperation
		target    uuid.UUID
		id        string
		wantErr   error
	}{
		{"本公司本品类", access.OrderBusinessSI, access.OrderDelete, company, orderID.String(), nil},
		{"异品类", access.OrderBusinessSE, access.OrderDelete, company, orderID.String(), biz.ErrPermissionDenied},
		{"异公司", access.OrderBusinessSI, access.OrderDelete, other, orderID.String(), biz.ErrPermissionDenied},
		{"仅编辑权", access.OrderBusinessSI, access.OrderUpdate, company, orderID.String(), biz.ErrPermissionDenied},
		{"有权限但主键无效", access.OrderBusinessSI, access.OrderDelete, company, "bad-id", biz.ErrOrderDeleteInvalidArgument},
	} {
		t.Run(tc.name, func(t *testing.T) {
			principal := principalWithOrderPermission(tc.business, tc.operation)
			principal.Organization.ID = company
			principal.OrganizationNodes = serverOrganizationNodes(company, other)
			policy := &biz.SessionPolicy{CookieName: "sid", TTL: time.Hour, SameSite: "lax"}
			auth := biz.NewAuthUsecase(&middlewareAuthRepoStub{
				session: &biz.Session{UserID: uuid.New(), OrganizationID: company, ExpiresAt: time.Now().Add(time.Hour)}, principal: principal,
			}, policy, nil, nil)
			orders := biz.NewOrderUsecase(&anchorAwareOrderRepoStub{order: &biz.Order{
				ID: orderID, OrganizationID: tc.target, BusinessType: biz.OrderBusinessSI,
			}}, nil, nil, nil, nil)
			ctx := transport.NewServerContext(t.Context(), &middlewareTransport{operation: orderv1.OperationOrderServiceDeleteOrder, cookie: "sid=valid"})
			called := false
			_, err := Authorization(auth, policy, orders, nil, nil)(func(ctx context.Context, _ any) (any, error) {
				called = true
				effective, err := biz.RequirePrincipal(ctx)
				if err != nil || effective.Organization.ID != company {
					t.Fatalf("删除必须保留会话公司: %v, %v", effective, err)
				}
				return nil, nil
			})(ctx, &orderv1.DeleteOrderRequest{Id: tc.id})
			if err != tc.wantErr || called != (tc.wantErr == nil) {
				t.Fatalf("删除授权错误: %v, called=%v", err, called)
			}
		})
	}
}

func principalWithOrderPermission(businessType access.OrderBusinessType, operation access.OrderOperation) *biz.Principal {
	permission := access.OrderPermission(businessType, operation)
	organizationID := uuid.New()
	return &biz.Principal{
		Organization:      biz.Organization{Kind: biz.OrganizationKindCompany, ID: organizationID},
		OrganizationNodes: serverOrganizationNodes(organizationID),
		RoleGrants:        []biz.RoleGrant{serverRoleGrant("operator", biz.DataScopeOrganization, []string{permission})},
	}
}

func serverRoleGrant(code string, scope biz.DataScope, permissions []string) biz.RoleGrant {
	permissionSet := make(map[string]struct{}, len(permissions))
	for _, permission := range permissions {
		permissionSet[permission] = struct{}{}
	}
	return biz.RoleGrant{RoleID: uuid.New(), RoleCode: code, DataScope: scope, Permissions: permissionSet}
}

func serverOrganizationNodes(ids ...uuid.UUID) []biz.OrganizationScopeNode {
	result := make([]biz.OrganizationScopeNode, 0, len(ids))
	for _, id := range ids {
		result = append(result, biz.OrganizationScopeNode{Kind: biz.OrganizationKindCompany, ID: id})
	}
	return result
}

type anchorAwareOrderRepoStub struct {
	biz.OrderRepo
	order *biz.Order
}

func (s *anchorAwareOrderRepoStub) FindAuthorized(_ context.Context, id uuid.UUID, scopes []biz.OrderOrganizationScope) (*biz.Order, error) {
	// 仅锚点订单 ID 能命中；共享箱 ID 等其他 ID 一律查不到
	if s.order != nil && id == s.order.ID {
		for _, scope := range scopes {
			if scope.BusinessType == s.order.BusinessType {
				for _, organizationID := range scope.OrganizationIDs {
					if organizationID == s.order.OrganizationID {
						return s.order, nil
					}
				}
			}
		}
	}
	return nil, biz.ErrOrderNotFound
}

func (s *anchorAwareOrderRepoStub) Get(context.Context, uuid.UUID, uuid.UUID) (*biz.Order, error) {
	return nil, biz.ErrOrderNotFound
}

// sharedContainerAuthRequests 返回全部共享箱请求及其所需权限操作
func sharedContainerAuthRequests(anchorOrderID uuid.UUID) []struct {
	name      string
	request   any
	operation access.OrderOperation
} {
	containerID := uuid.New()
	return []struct {
		name      string
		request   any
		operation access.OrderOperation
	}{
		{"ListSeaSharedContainers", &orderv1.ListSeaSharedContainersRequest{OrderId: anchorOrderID.String(), TransportExecutionId: uuid.New().String()}, access.OrderContainerRead},
		{"GetSeaSharedContainer", &orderv1.GetSeaSharedContainerRequest{OrderId: anchorOrderID.String(), Id: containerID.String()}, access.OrderContainerRead},
		{"ListSeaSharedContainerCandidates", &orderv1.ListSeaSharedContainerCandidatesRequest{OrderId: anchorOrderID.String(), TransportExecutionId: uuid.New().String()}, access.OrderContainerRead},
		{"CreateSeaSharedContainer", &orderv1.CreateSeaSharedContainerRequest{OrderId: anchorOrderID.String()}, access.OrderContainerCreate},
		{"UpdateSeaSharedContainer", &orderv1.UpdateSeaSharedContainerRequest{OrderId: anchorOrderID.String(), Id: containerID.String()}, access.OrderContainerUpdate},
		{"DeleteSeaSharedContainer", &orderv1.DeleteSeaSharedContainerRequest{OrderId: anchorOrderID.String(), Id: containerID.String()}, access.OrderContainerDelete},
		{"SaveSeaSharedContainerAllocationsDraft", &orderv1.SaveSeaSharedContainerAllocationsDraftRequest{OrderId: anchorOrderID.String(), Id: containerID.String()}, access.OrderContainerUpdate},
		{"ConfirmSeaSharedContainer", &orderv1.ConfirmSeaSharedContainerRequest{OrderId: anchorOrderID.String(), Id: containerID.String()}, access.OrderContainerUpdate},
		{"WithdrawSeaSharedContainer", &orderv1.WithdrawSeaSharedContainerRequest{OrderId: anchorOrderID.String(), Id: containerID.String()}, access.OrderContainerUpdate},
	}
}

func TestSharedContainerRequestsAuthorizeThroughAnchorOrder(t *testing.T) {
	organizationID := uuid.New()
	anchorOrder := &biz.Order{ID: uuid.New(), OrganizationID: organizationID, BusinessType: biz.OrderBusinessSE}
	repo := &anchorAwareOrderRepoStub{order: anchorOrder}
	orderUsecase := biz.NewOrderUsecase(repo, nil, nil, newReminderModeCreditControl(), nil)

	for _, tc := range sharedContainerAuthRequests(anchorOrder.ID) {
		principal := principalWithOrderPermission(access.OrderBusinessSE, tc.operation)
		principal.Organization = biz.Organization{Kind: biz.OrganizationKindCompany, ID: organizationID}
		principal.OrganizationNodes = serverOrganizationNodes(organizationID)
		rule := accessRule{orderOperation: tc.operation, scope: biz.DataScopeOrganization}

		order, direct := requestOrder(t.Context(), tc.request, orderUsecase, orderOrganizationScopes(principal, tc.operation, orderOperationWrites(tc.operation)))
		if !direct || order == nil || order.ID != anchorOrder.ID {
			t.Fatalf("%s 应通过 order_id 锚点定位 SE 订单，实际 order=%v direct=%v", tc.name, order, direct)
		}
		if hasPermission(tc.request, principal, rule) {
			t.Fatalf("直接订单请求不得回退到未限定 ID 的通用鉴权路径: %s", tc.name)
		}
	}
}

func TestSharedContainerRequestsDeniedWithoutMatchingPermission(t *testing.T) {
	organizationID := uuid.New()
	anchorOrder := &biz.Order{ID: uuid.New(), OrganizationID: organizationID, BusinessType: biz.OrderBusinessSE}
	orderUsecase := biz.NewOrderUsecase(&anchorAwareOrderRepoStub{order: anchorOrder}, nil, nil, newReminderModeCreditControl(), nil)

	for _, tc := range sharedContainerAuthRequests(anchorOrder.ID) {
		// 持有其他业务线的同名细粒度权限不得授权 SE 共享箱
		otherLine := principalWithOrderPermission(access.OrderBusinessSI, tc.operation)
		order, direct := requestOrder(t.Context(), tc.request, orderUsecase, orderOrganizationScopes(otherLine, tc.operation, orderOperationWrites(tc.operation)))
		if !direct || order != nil {
			t.Fatalf("SI %s 权限不应授权 SE 共享箱 %s", tc.operation, tc.name)
		}
		// 完全没有对应权限时拒绝
		none := principalWithOrderPermission(access.OrderBusinessSE, access.OrderCargoItemRead)
		order, direct = requestOrder(t.Context(), tc.request, orderUsecase, orderOrganizationScopes(none, tc.operation, orderOperationWrites(tc.operation)))
		if !direct || order != nil {
			t.Fatalf("无 SE %s 权限时 %s 应拒绝", tc.operation, tc.name)
		}
	}
}

func TestSharedContainerIdIsNotTreatedAsOrderID(t *testing.T) {
	anchorOrder := &biz.Order{ID: uuid.New(), OrganizationID: uuid.New(), BusinessType: biz.OrderBusinessSE}
	orderUsecase := biz.NewOrderUsecase(&anchorAwareOrderRepoStub{order: anchorOrder}, nil, nil, newReminderModeCreditControl(), nil)

	// 缺少 order_id 时，GetId()（共享箱 ID）会被当成订单 ID 查询并失败，授权必须拒绝
	legacyRequest := &orderv1.GetSeaSharedContainerRequest{Id: uuid.New().String()}
	principal := principalWithOrderPermission(access.OrderBusinessSE, access.OrderContainerRead)
	order, direct := requestOrder(t.Context(), legacyRequest, orderUsecase, orderOrganizationScopes(principal, access.OrderContainerRead, false))
	if !direct || order != nil {
		t.Fatalf("缺少 order_id 的共享箱请求应无法定位订单并拒绝，实际 order=%v direct=%v", order, direct)
	}
	if _, ok := requestOrderBusinessType(legacyRequest); ok {
		t.Fatal("缺少 order_id 的共享箱请求不应解析出业务类型")
	}

	// 携带 order_id 时，中间件优先 GetOrderId()，共享箱 id 不参与订单定位
	anchoredRequest := &orderv1.DeleteSeaSharedContainerRequest{OrderId: anchorOrder.ID.String(), Id: uuid.New().String()}
	if _, ok := requestOrderBusinessType(anchoredRequest); ok {
		t.Fatal("携带 order_id 的请求不得通过未受限的业务类型预查询")
	}
}

func TestSharedContainerAnchorOrderResolvesOrganizationContext(t *testing.T) {
	// 多组织场景：锚点订单所在组织成为有效组织上下文
	anchorOrg := uuid.New()
	principalOrg := uuid.New()
	anchorOrder := &biz.Order{ID: uuid.New(), OrganizationID: anchorOrg, BusinessType: biz.OrderBusinessSE}
	repo := &anchorAwareOrderRepoStub{order: anchorOrder}
	orderUsecase := biz.NewOrderUsecase(repo, nil, nil, newReminderModeCreditControl(), nil)

	principal := &biz.Principal{
		Organization:      biz.Organization{Kind: biz.OrganizationKindCompany, ID: principalOrg},
		OrganizationNodes: serverOrganizationNodes(principalOrg, anchorOrg),
		RoleGrants: []biz.RoleGrant{serverRoleGrant("operator", biz.DataScopeAll,
			[]string{access.OrderPermission(access.OrderBusinessSE, access.OrderContainerRead)})},
	}

	request := &orderv1.ListSeaSharedContainersRequest{OrderId: anchorOrder.ID.String(), TransportExecutionId: uuid.New().String()}
	order, direct := requestOrder(t.Context(), request, orderUsecase, orderOrganizationScopes(principal, access.OrderContainerRead, false))
	if !direct || order != nil {
		t.Fatal("不得定位其他公司的锚点订单")
	}
	principal.Organization.ID = anchorOrg
	order, direct = requestOrder(t.Context(), request, orderUsecase, orderOrganizationScopes(principal, access.OrderContainerRead, false))
	if !direct || order == nil {
		t.Fatal("切换公司后本公司锚点订单应可定位")
	}
	if order.OrganizationID != anchorOrg {
		t.Fatal("授权查询应返回本公司锚点订单")
	}

	// 无任何权限授权时拒绝
	noAccess := &biz.Principal{Organization: biz.Organization{Kind: biz.OrganizationKindCompany, ID: principalOrg}, OrganizationNodes: serverOrganizationNodes(principalOrg, anchorOrg)}
	denied, direct := requestOrder(t.Context(), request, orderUsecase, orderOrganizationScopes(noAccess, access.OrderContainerRead, false))
	if !direct || denied != nil {
		t.Fatal("无任何权限授权时应拒绝")
	}
}

func TestRequestOrderRejectsCrossOrganizationUpdateOutsideScope(t *testing.T) {
	tianjinID := uuid.New()
	beijingID := uuid.New()
	order := &biz.Order{ID: uuid.New(), OrganizationID: beijingID, BusinessType: biz.OrderBusinessSE}
	usecase := biz.NewOrderUsecase(&anchorAwareOrderRepoStub{order: order}, nil, nil, newReminderModeCreditControl(), nil)
	principal := &biz.Principal{
		Organization:      biz.Organization{Kind: biz.OrganizationKindCompany, ID: tianjinID},
		OrganizationNodes: serverOrganizationNodes(tianjinID, beijingID),
		RoleGrants: []biz.RoleGrant{serverRoleGrant("order-editor", biz.DataScopeOrganization,
			[]string{access.OrderPermission(access.OrderBusinessSE, access.OrderUpdate)})},
	}

	resolved, direct := requestOrder(t.Context(), &orderv1.UpdateOrderRequest{Id: order.ID.String()}, usecase, orderOrganizationScopes(principal, access.OrderUpdate, true))
	if !direct || resolved != nil {
		t.Fatal("范围外北京订单不得通过订单更新的授权查询")
	}
}

func TestRequestOrderDoesNotBorrowFinanceRoleScope(t *testing.T) {
	tianjinID := uuid.New()
	beijingID := uuid.New()
	order := &biz.Order{ID: uuid.New(), OrganizationID: beijingID, BusinessType: biz.OrderBusinessSE}
	usecase := biz.NewOrderUsecase(&anchorAwareOrderRepoStub{order: order}, nil, nil, newReminderModeCreditControl(), nil)
	principal := &biz.Principal{
		Organization:      biz.Organization{Kind: biz.OrganizationKindCompany, ID: tianjinID},
		OrganizationNodes: serverOrganizationNodes(tianjinID, beijingID),
		RoleGrants: []biz.RoleGrant{
			serverRoleGrant("order-reader", biz.DataScopeOrganization, []string{access.OrderPermission(access.OrderBusinessSE, access.OrderRead)}),
			serverRoleGrant("finance-reader", biz.DataScopeAll, []string{"finance.bill.read"}),
		},
	}

	resolved, direct := requestOrder(t.Context(), &orderv1.GetOrderRequest{Id: order.ID.String()}, usecase, orderOrganizationScopes(principal, access.OrderRead, false))
	if !direct || resolved != nil {
		t.Fatal("财务角色的更大范围不得被订单 read 权限借用")
	}
}

func TestDisabledSelfCannotPassResourcePermissionGates(t *testing.T) {
	tests := []struct {
		name       string
		request    any
		permission string
		operation  access.OrderOperation
	}{
		{"账单查询", &financev1.ListBillsRequest{}, access.FinanceBillRead, ""},
		{"账单写入", &financev1.CreateBillBatchRequest{}, access.FinanceBillCreate, ""},
		{"往来单位查询", &partnerv1.ListPartnersRequest{}, access.PartnerRead, ""},
		{"往来单位写入", &partnerv1.CreatePartnerRequest{}, access.PartnerCreate, ""},
		{"订单查询", &orderv1.ListOrdersRequest{}, access.OrderPermission(access.OrderBusinessSE, access.OrderRead), access.OrderRead},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			id := uuid.New()
			p := &biz.Principal{Organization: biz.Organization{ID: id, Kind: biz.OrganizationKindCompany}, OrganizationNodes: serverOrganizationNodes(id),
				RoleGrants: []biz.RoleGrant{serverRoleGrant("legacy", biz.DataScopeSelf, []string{tt.permission}), serverRoleGrant("other", biz.DataScopeAll, []string{"unrelated"})}}
			rule := accessRule{permission: tt.permission, scope: biz.DataScopeOrganization, orderOperation: tt.operation}
			if hasPermission(tt.request, p, rule) {
				t.Fatal("self 不得借无关角色范围通过资源门禁")
			}
			p.RoleGrants = append(p.RoleGrants, serverRoleGrant("valid", biz.DataScopeOrganization, []string{tt.permission}))
			if !hasPermission(tt.request, p, rule) {
				t.Fatal("同权限有效组织角色仍应放行")
			}
		})
	}
}

func TestRequestPartnerRolesUsesResourcePermissionScope(t *testing.T) {
	companyID, otherCompanyID := uuid.New(), uuid.New()
	partner := &biz.Partner{ID: uuid.New(), OrganizationID: companyID}
	request := &partnerv1.UpdatePartnerRolesRequest{PartnerId: partner.ID.String()}
	for _, tc := range []struct {
		name           string
		permissions    []string
		organizationID uuid.UUID
		allowed        bool
	}{
		{name: "本公司编辑", permissions: []string{access.PartnerUpdate}, organizationID: companyID, allowed: true},
		{name: "只有查看", permissions: []string{access.PartnerRead}, organizationID: companyID},
		{name: "其他公司编辑", permissions: []string{access.PartnerUpdate}, organizationID: otherCompanyID},
	} {
		t.Run(tc.name, func(t *testing.T) {
			repo := &authorizationPartnerRepoStub{partner: partner}
			principal := &biz.Principal{
				Organization:      biz.Organization{Kind: biz.OrganizationKindCompany, ID: tc.organizationID},
				OrganizationNodes: serverOrganizationNodes(companyID, otherCompanyID),
				RoleGrants:        []biz.RoleGrant{serverRoleGrant("partner-editor", biz.DataScopeOrganization, tc.permissions)},
			}
			resolved, direct := requestPartner(t.Context(), request, biz.NewPartnerUsecase(repo), partnerOrganizationIDs(principal, access.PartnerUpdate, true))
			if !direct || (resolved != nil) != tc.allowed {
				t.Fatalf("角色写入资源鉴权不正确: resolved=%+v direct=%v", resolved, direct)
			}
		})
	}
}
