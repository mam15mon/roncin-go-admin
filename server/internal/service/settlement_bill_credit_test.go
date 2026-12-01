package service

import (
	"context"
	"encoding/json"
	"reflect"
	"testing"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"
	"google.golang.org/protobuf/encoding/protojson"

	v1 "github.com/roncin/roncin-go-admin/server/api/finance/v1"
	"github.com/roncin/roncin-go-admin/server/internal/access"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
)

type billCounterpartyCreditRepoStub struct {
	biz.FinanceBillRepo
	organizationIDs []uuid.UUID
	billID          uuid.UUID
	credit          *biz.FinanceBillCounterpartyCredit
}

func (s *billCounterpartyCreditRepoStub) GetBillCounterpartyCredit(_ context.Context, organizationIDs []uuid.UUID, billID uuid.UUID) (*biz.FinanceBillCounterpartyCredit, error) {
	s.organizationIDs = organizationIDs
	s.billID = billID
	return s.credit, nil
}

func TestGetBillCounterpartyCreditReadScopeAndWire(t *testing.T) {
	organizationID, otherOrganizationID, billID := uuid.New(), uuid.New(), uuid.New()
	principal := &biz.Principal{
		Organization: biz.Organization{ID: organizationID, Kind: biz.OrganizationKindCompany},
		OrganizationNodes: []biz.OrganizationScopeNode{
			{ID: organizationID, Kind: biz.OrganizationKindCompany},
			{ID: otherOrganizationID, Kind: biz.OrganizationKindCompany},
		},
		RoleGrants: []biz.RoleGrant{{RoleCode: "bill-reader", DataScope: biz.DataScopeOrganization, Permissions: map[string]struct{}{access.FinanceBillRead: {}}}},
	}
	repo := &billCounterpartyCreditRepoStub{}
	svc := &SettlementService{billUsecase: biz.NewFinanceBillUsecase(repo, nil, nil, nil)}
	request := &v1.GetBillCounterpartyCreditRequest{Id: billID.String()}

	withoutBillRead := *principal
	withoutBillRead.RoleGrants = nil
	if _, err := svc.GetBillCounterpartyCredit(biz.WithPrincipal(t.Context(), &withoutBillRead), request); err != biz.ErrPermissionDenied {
		t.Fatalf("缺少账单读取权限应被拒绝，实际 %v", err)
	}
	if repo.billID != uuid.Nil {
		t.Fatal("权限拒绝后不应查询账单")
	}

	limit, currency := decimal.RequireFromString("100.1"), "CNY"
	for _, tc := range []struct {
		name   string
		credit *biz.FinanceBillCounterpartyCredit
		wire   map[string]any
	}{
		{
			name: "应收信用金额固定两位小数",
			credit: &biz.FinanceBillCounterpartyCredit{
				CreditLimitAmount: &limit, CreditCurrency: &currency,
				CurrentUnsettledAmount: decimal.RequireFromString("150.256"), IsCreditExceeded: true,
			},
			wire: map[string]any{"creditLimitAmount": "100.10", "creditCurrency": "CNY", "currentUnsettledAmount": "150.26", "isCreditExceeded": true},
		},
		{
			name:   "散客应付以零金额响应且省略可空额度",
			credit: &biz.FinanceBillCounterpartyCredit{IsCasual: true, CurrentUnsettledAmount: decimal.Zero},
			wire:   map[string]any{"isCasual": true, "currentUnsettledAmount": "0.00"},
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			repo.credit = tc.credit
			response, err := svc.GetBillCounterpartyCredit(biz.WithPrincipal(t.Context(), principal), request)
			if err != nil || !response.GetSuccess() {
				t.Fatalf("仅持有账单读取权限即可查询，实际响应为 %v，错误为 %v", response, err)
			}
			if repo.billID != billID || len(repo.organizationIDs) != 1 || repo.organizationIDs[0] != organizationID {
				t.Fatalf("仓储应使用当前公司及请求账单，实际公司=%v，账单=%v", repo.organizationIDs, repo.billID)
			}
			wire, err := protojson.Marshal(response.GetData())
			if err != nil {
				t.Fatal(err)
			}
			var data map[string]any
			if err := json.Unmarshal(wire, &data); err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(data, tc.wire) {
				t.Fatalf("响应数据为 %s，期望 %v", wire, tc.wire)
			}
		})
	}
}
