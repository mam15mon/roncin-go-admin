package service

import (
	"context"
	"testing"

	"github.com/google/uuid"
	v1 "github.com/roncin/roncin-go-admin/server/api/finance/v1"
	"github.com/roncin/roncin-go-admin/server/internal/access"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"google.golang.org/protobuf/types/known/wrapperspb"
)

type financeCustomSettingServiceRepoStub struct {
	biz.FinanceCustomSettingRepo
	policy *biz.CreditLimitControlPolicy
}

func (s *financeCustomSettingServiceRepoStub) GetCreditLimitControlPolicy(_ context.Context, organizationID uuid.UUID) (*biz.CreditLimitControlPolicy, error) {
	return &biz.CreditLimitControlPolicy{OrganizationID: organizationID, AllowSelectionWhenCreditExceeded: true}, nil
}

func TestCustomSettingUpdatesRejectMissingExpectedVersion(t *testing.T) {
	ctx := biz.WithPrincipal(context.Background(), &biz.Principal{
		UserID:       uuid.New(),
		Organization: biz.Organization{Kind: biz.OrganizationKindCompany, ID: uuid.New()},
	})

	t.Run("信用额度管控策略", func(t *testing.T) {
		service := &SettlementService{}
		_, err := service.UpdateCreditLimitControlPolicy(ctx, &v1.UpdateCreditLimitControlPolicyRequest{})
		if err != biz.ErrFinanceCustomSettingInvalidArgument {
			t.Fatalf("未传 expected_version 时错误为 %v，期望 %v", err, biz.ErrFinanceCustomSettingInvalidArgument)
		}
	})
}

func TestGetCreditLimitControlPolicyReturnsCurrentOrganizationUpdateCapability(t *testing.T) {
	organizationID := uuid.New()
	service := &SettlementService{customSettingUsecase: biz.NewFinanceCustomSettingUsecase(&financeCustomSettingServiceRepoStub{})}
	newContext := func(includeRead, includeUpdate bool) context.Context {
		permissions := map[string]struct{}{}
		if includeRead {
			permissions[access.FinanceBillRead] = struct{}{}
		}
		if includeUpdate {
			permissions[access.FinanceBillConfigure] = struct{}{}
		}
		return biz.WithPrincipal(context.Background(), &biz.Principal{
			UserID: uuid.New(), Organization: biz.Organization{Kind: biz.OrganizationKindCompany, ID: organizationID},
			OrganizationNodes: []biz.OrganizationScopeNode{{Kind: biz.OrganizationKindCompany, ID: organizationID}},
			RoleGrants:        []biz.RoleGrant{{RoleCode: "settings", DataScope: biz.DataScopeOrganization, Permissions: permissions}},
		})
	}

	response, err := service.GetCreditLimitControlPolicy(newContext(true, true), &v1.GetCreditLimitControlPolicyRequest{})
	if err != nil || !response.GetCanUpdate() {
		t.Fatalf("当前组织同时具备读取和更新权限应可编辑: response=%#v err=%v", response, err)
	}
	updated, updateErr := service.UpdateCreditLimitControlPolicy(newContext(true, true), &v1.UpdateCreditLimitControlPolicyRequest{ExpectedVersion: wrapperspb.UInt64(0), AllowSelectionWhenCreditExceeded: true})
	if updateErr != nil || updated.GetData().GetOrganizationId() != organizationID.String() {
		t.Fatalf("策略必须保存到当前公司: response=%#v err=%v", updated, updateErr)
	}
	response, err = service.GetCreditLimitControlPolicy(newContext(true, false), &v1.GetCreditLimitControlPolicyRequest{})
	if err != nil || response.GetCanUpdate() {
		t.Fatalf("当前组织缺少更新权限时不应可编辑: response=%#v err=%v", response, err)
	}
	if _, err := service.GetCreditLimitControlPolicy(newContext(false, true), &v1.GetCreditLimitControlPolicyRequest{}); err != biz.ErrPermissionDenied {
		t.Fatalf("缺少账单读取权限错误 = %v，期望 %v", err, biz.ErrPermissionDenied)
	}
	if _, err := service.UpdateCreditLimitControlPolicy(newContext(true, false), &v1.UpdateCreditLimitControlPolicyRequest{ExpectedVersion: wrapperspb.UInt64(0)}); err != biz.ErrPermissionDenied {
		t.Fatalf("缺少账单更新权限错误 = %v，期望 %v", err, biz.ErrPermissionDenied)
	}
}

func TestPolicyToAPICarriesUpdatedByName(t *testing.T) {
	actorID := uuid.New()
	credit := creditLimitControlPolicyToAPI(&biz.CreditLimitControlPolicy{OrganizationID: uuid.New(), AllowSelectionWhenCreditExceeded: true, Version: 2, UpdatedBy: &actorID, UpdatedByName: "李四"})
	if credit.GetUpdatedByName() != "李四" {
		t.Fatalf("信用额度管控策略操作人姓名 = %q，期望 %q", credit.GetUpdatedByName(), "李四")
	}
	creditNoName := creditLimitControlPolicyToAPI(&biz.CreditLimitControlPolicy{OrganizationID: uuid.New(), AllowSelectionWhenCreditExceeded: true})
	if creditNoName.UpdatedByName != nil {
		t.Fatalf("操作人不可考时不应下发姓名，实际 %#v", creditNoName.UpdatedByName)
	}
}

func (s *financeCustomSettingServiceRepoStub) SaveCreditLimitControlPolicy(_ context.Context, organizationID, _ uuid.UUID, policy *biz.CreditLimitControlPolicy, _ uint64, _ *biz.AuditEvent) (*biz.CreditLimitControlPolicy, error) {
	s.policy = policy
	policy.OrganizationID = organizationID
	return policy, nil
}

func TestSystemWorkspaceCannotConfigureCompanyPolicy(t *testing.T) {
	id := uuid.New()
	repo := &financeCustomSettingServiceRepoStub{}
	service := &SettlementService{customSettingUsecase: biz.NewFinanceCustomSettingUsecase(repo)}
	principal := &biz.Principal{UserID: uuid.New(), Organization: biz.Organization{ID: id, Kind: biz.OrganizationKindSystem}, OrganizationNodes: []biz.OrganizationScopeNode{{ID: id, Kind: biz.OrganizationKindSystem}}, RoleGrants: []biz.RoleGrant{{DataScope: biz.DataScopeAll, Permissions: map[string]struct{}{access.FinanceBillConfigure: {}, access.FinanceBillRead: {}}}}}
	ctx := biz.WithPrincipal(context.Background(), principal)
	if _, err := service.GetCreditLimitControlPolicy(ctx, &v1.GetCreditLimitControlPolicyRequest{}); err != biz.ErrOperatingCompanyRequired {
		t.Fatalf("系统工作台不可读取公司信用策略: %v", err)
	}
	if _, err := service.UpdateCreditLimitControlPolicy(ctx, &v1.UpdateCreditLimitControlPolicyRequest{ExpectedVersion: wrapperspb.UInt64(0)}); err != biz.ErrOperatingCompanyRequired {
		t.Fatalf("系统工作台不可修改公司信用策略: %v", err)
	}
	if repo.policy != nil {
		t.Fatal("拒绝请求不能写入策略")
	}
}
