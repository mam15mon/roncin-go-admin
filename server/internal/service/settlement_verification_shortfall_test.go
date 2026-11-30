package service

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"
	v1 "github.com/roncin/roncin-go-admin/server/api/finance/v1"
	"github.com/roncin/roncin-go-admin/server/internal/access"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
)

type shortfallReachedRepoErr struct{}

func (shortfallReachedRepoErr) Error() string { return "reached repo after permission check" }

type shortfallPermVerificationRepoStub struct {
	biz.VerificationRepo
}

func (shortfallPermVerificationRepoStub) LockBillOrders(context.Context, uuid.UUID, []uuid.UUID) error {
	return nil
}

func (shortfallPermVerificationRepoStub) LockCashflows(context.Context, uuid.UUID, []uuid.UUID) error {
	return nil
}

func (shortfallPermVerificationRepoStub) LockNumberRules(context.Context, uuid.UUID, ...biz.DocumentType) error {
	return nil
}

func (shortfallPermVerificationRepoStub) GetByKey(context.Context, uuid.UUID, string) (*biz.FinanceVerification, error) {
	return nil, nil
}

type shortfallPermCashflowRepoStub struct {
	biz.FinanceCashflowRepo
}

func (shortfallPermCashflowRepoStub) GetByIdempotencyKey(context.Context, uuid.UUID, string) (*biz.FinanceCashflow, error) {
	return nil, shortfallReachedRepoErr{}
}

func TestVerificationShortfallRequiresEachPermission(t *testing.T) {
	for _, scenario := range []string{"缺流水创建", "仅流水创建权允许差额手工汇率", "其他公司", "未带差额时不接受空流水ID"} {
		t.Run(scenario, func(t *testing.T) {
			org := uuid.New()
			permissions := map[string]struct{}{access.FinanceVerificationCreate: {}, access.FinanceCashflowCreate: {}}
			request := &v1.CreateVerificationRequest{Allocations: []*v1.VerificationAllocationInput{{BillId: uuid.NewString(), Amount: "40"}}, VerificationDate: "2026-11-14", IdempotencyKey: "permission-test", ShortfallCashflow: &v1.VerificationShortfallCashflow{OrganizationId: org.String(), Direction: "RECEIVABLE", SettlementPartyId: uuid.NewString(), Currency: "CNY", Amount: "40", TransactionDate: "2026-11-14", OurAccount: "收款账户", PaymentMethod: "BANK_TRANSFER"}}
			switch scenario {
			case "缺流水创建":
				delete(permissions, access.FinanceCashflowCreate)
			case "仅流水创建权允许差额手工汇率":
				rate := "1"
				request.ShortfallCashflow.ExchangeRate = &rate
			case "其他公司":
				request.ShortfallCashflow.OrganizationId = uuid.NewString()
			case "未带差额时不接受空流水ID":
				request.ShortfallCashflow = nil
			}
			principal := &biz.Principal{UserID: uuid.New(), Organization: biz.Organization{ID: org, Kind: biz.OrganizationKindCompany}, OrganizationNodes: []biz.OrganizationScopeNode{{ID: org, Kind: biz.OrganizationKindCompany}}, RoleGrants: []biz.RoleGrant{{RoleCode: "finance", DataScope: biz.DataScopeOrganization, Permissions: permissions}}}
			service := &SettlementService{
				verificationUsecase: biz.NewVerificationUsecase(shortfallPermVerificationRepoStub{}, biz.NewExchangeRateUsecase(nil, nil), settlementServiceTransactorStub{}, nil),
				cashflowUsecase:     biz.NewFinanceCashflowUsecase(shortfallPermCashflowRepoStub{}, biz.NewExchangeRateUsecase(nil, nil)),
			}
			_, err := service.CreateVerification(biz.WithPrincipal(context.Background(), principal), request)
			switch scenario {
			case "未带差额时不接受空流水ID":
				if err != biz.ErrVerificationInvalid {
					t.Fatalf("error=%v，期望非法参数", err)
				}
			case "仅流水创建权允许差额手工汇率":
				if !errors.Is(err, shortfallReachedRepoErr{}) {
					t.Fatalf("有流水创建权应通过权限校验进入差额创建，实际 error=%v", err)
				}
			default:
				if err != biz.ErrPermissionDenied {
					t.Fatalf("error=%v，期望权限拒绝", err)
				}
			}
		})
	}
}
