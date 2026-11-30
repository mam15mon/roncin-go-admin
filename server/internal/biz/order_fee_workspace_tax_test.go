package biz

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

type feeReviewWorkspaceRepo struct{ calls int }

func (r *feeReviewWorkspaceRepo) Get(context.Context, *Principal, uuid.UUID) (*OrderFeeReview, error) {
	r.calls++
	return &OrderFeeReview{}, nil
}

func TestOrderFeeReviewRequiresEnabledCurrentCompany(t *testing.T) {
	company := uuid.New()
	valid := &Principal{UserID: uuid.New(), Organization: Organization{ID: company, Kind: OrganizationKindCompany}, OrganizationNodes: []OrganizationScopeNode{{ID: company, Kind: OrganizationKindCompany}}}
	for _, tc := range []struct {
		name      string
		principal *Principal
		allowed   bool
	}{
		{"未登录", nil, false}, {"启用公司", valid, true},
		{"系统工作区", &Principal{UserID: valid.UserID, Organization: Organization{ID: company, Kind: OrganizationKindSystem}}, false},
		{"禁用公司", &Principal{UserID: valid.UserID, Organization: valid.Organization, OrganizationNodes: []OrganizationScopeNode{{ID: company, Kind: OrganizationKindCompany, Disabled: true}}}, false},
		{"工作区与身份不一致", &Principal{UserID: valid.UserID, Organization: valid.Organization, OrganizationNodes: valid.OrganizationNodes, WorkspaceOrganizationID: uuid.New()}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			repo := &feeReviewWorkspaceRepo{}
			_, err := NewOrderFeeReviewUsecase(repo).Get(context.Background(), tc.principal, uuid.New())
			if tc.allowed {
				if err != nil || repo.calls != 1 {
					t.Fatalf("当前公司读取应进入仓储: %v calls=%d", err, repo.calls)
				}
			} else if !errors.Is(err, ErrFeeReviewForbidden) || repo.calls != 0 {
				t.Fatalf("无效工作区不得进入仓储: %v calls=%d", err, repo.calls)
			}
		})
	}
}

func TestOrderFeeCorrectionExplicitTaxRateChange(t *testing.T) {
	zero, six, thirteen := decimal.Zero, decimal.NewFromInt(6), decimal.NewFromInt(13)
	for _, tc := range []struct {
		name          string
		before, after *OrderFee
		catalog       *decimal.Decimal
		changed       bool
	}{
		{"新增显式等于目录", nil, &OrderFee{TaxRateOverride: &six}, &six, false},
		{"新增显式零税率", nil, &OrderFee{TaxRateOverride: &zero}, &six, true},
		{"修改显式等于现有", &OrderFee{TaxRate: &zero}, &OrderFee{TaxRateOverride: &zero}, &six, false},
		{"修改显式变更", &OrderFee{TaxRate: &zero}, &OrderFee{TaxRateOverride: &thirteen}, &six, true},
		{"不显式提交即使目录变化", &OrderFee{TaxRate: &zero}, &OrderFee{TaxRate: &six}, &six, false},
		{"新增采用目录", nil, &OrderFee{TaxRate: &six}, &six, false},
		{"作废", &OrderFee{TaxRate: &six}, nil, &six, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := OrderFeeCorrectionTaxRateChanged(tc.before, tc.after, tc.catalog); got != tc.changed {
				t.Fatalf("显式更改=%v，期望%v", got, tc.changed)
			}
		})
	}
}
