package service

import (
	"context"
	"strings"
	"testing"

	"github.com/google/uuid"
	v1 "github.com/roncin/roncin-go-admin/server/api/finance/v1"
	"github.com/roncin/roncin-go-admin/server/internal/access"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
)

type cashflowListRepoStub struct {
	biz.FinanceCashflowRepo
	organizationIDs []uuid.UUID
	filter          biz.FinanceCashflowFilter
}

func (s *cashflowListRepoStub) ListScoped(_ context.Context, organizationIDs []uuid.UUID, filter biz.FinanceCashflowFilter) (*biz.FinanceCashflowListResult, error) {
	s.organizationIDs = append([]uuid.UUID(nil), organizationIDs...)
	s.filter = filter
	return &biz.FinanceCashflowListResult{}, nil
}

type verificationListRepoStub struct {
	biz.VerificationRepo
	organizationIDs []uuid.UUID
	filter          biz.VerificationFilter
}

func (s *verificationListRepoStub) ListScoped(_ context.Context, organizationIDs []uuid.UUID, filter biz.VerificationFilter) (*biz.VerificationListResult, error) {
	s.organizationIDs = append([]uuid.UUID(nil), organizationIDs...)
	s.filter = filter
	return &biz.VerificationListResult{}, nil
}

type nettingListRepoStub struct {
	biz.FinanceNettingRepo
	organizationIDs []uuid.UUID
	filter          biz.FinanceNettingFilter
}

func (s *nettingListRepoStub) List(_ context.Context, organizationIDs []uuid.UUID, filter biz.FinanceNettingFilter) (*biz.FinanceNettingListResult, error) {
	s.organizationIDs = append([]uuid.UUID(nil), organizationIDs...)
	s.filter = filter
	return &biz.FinanceNettingListResult{}, nil
}

func financeReadPrincipal(org uuid.UUID, perms ...string) *biz.Principal {
	permMap := make(map[string]struct{}, len(perms))
	for _, perm := range perms {
		permMap[perm] = struct{}{}
	}
	return &biz.Principal{
		Organization:      biz.Organization{ID: org, Kind: biz.OrganizationKindCompany},
		OrganizationNodes: []biz.OrganizationScopeNode{{ID: org, Kind: biz.OrganizationKindCompany}},
		RoleGrants:        []biz.RoleGrant{{RoleCode: "finance-reader", DataScope: biz.DataScopeOrganization, Permissions: permMap}},
	}
}

func TestListCashflowsOnlyUnverifiedFilter(t *testing.T) {
	org := uuid.New()
	ctx := biz.WithPrincipal(context.Background(), financeReadPrincipal(org, access.FinanceCashflowRead))
	repo := &cashflowListRepoStub{}
	service := &SettlementService{cashflowUsecase: biz.NewFinanceCashflowUsecase(repo, nil)}

	onlyUnverified := true
	orgStr := org.String()
	resp, err := service.ListCashflows(ctx, &v1.ListCashflowsRequest{
		Page:           1,
		PageSize:       20,
		OrganizationId: &orgStr,
		OnlyUnverified: &onlyUnverified,
	})
	if err != nil || resp == nil {
		t.Fatalf("ListCashflows 失败: %v", err)
	}
	if !repo.filter.OnlyUnverified {
		t.Fatalf("期望透传 OnlyUnverified=true, 实际=%+v", repo.filter)
	}

	falseVal := false
	if _, err := service.ListCashflows(ctx, &v1.ListCashflowsRequest{
		Page:           1,
		PageSize:       20,
		OrganizationId: &orgStr,
		OnlyUnverified: &falseVal,
	}); err != nil {
		t.Fatalf("ListCashflows(false) 失败: %v", err)
	}
	if repo.filter.OnlyUnverified {
		t.Fatalf("期望透传 OnlyUnverified=false, 实际=%+v", repo.filter)
	}
}

func TestListVerificationsFiltersAndValidation(t *testing.T) {
	org, partyID, billID := uuid.New(), uuid.New(), uuid.New()
	ctx := biz.WithPrincipal(context.Background(), financeReadPrincipal(org, access.FinanceVerificationRead))
	repo := &verificationListRepoStub{}
	service := &SettlementService{verificationUsecase: biz.NewVerificationUsecase(repo, nil, nil, nil)}

	orgStr := org.String()
	dir := " receivable "
	partyStr := partyID.String()
	billStr := billID.String()
	resp, err := service.ListVerifications(ctx, &v1.ListVerificationsRequest{
		Page:              1,
		PageSize:          20,
		OrganizationId:    &orgStr,
		Direction:         &dir,
		SettlementPartyId: &partyStr,
		BillId:            &billStr,
	})
	if err != nil || resp == nil {
		t.Fatalf("ListVerifications 失败: %v", err)
	}
	if repo.filter.Direction != biz.OrderFeeReceivable ||
		repo.filter.SettlementPartyID == nil || *repo.filter.SettlementPartyID != partyID ||
		repo.filter.BillID == nil || *repo.filter.BillID != billID {
		t.Fatalf("期望透传 direction/party/bill 过滤参数, 实际=%+v", repo.filter)
	}

	badDir := "UNKNOWN"
	if _, err := service.ListVerifications(ctx, &v1.ListVerificationsRequest{
		Page: 1, PageSize: 20, OrganizationId: &orgStr, Direction: &badDir,
	}); err != biz.ErrVerificationInvalid {
		t.Fatalf("非法 direction 错误 = %v, 期望 %v", err, biz.ErrVerificationInvalid)
	}

	badUUID := "not-a-uuid"
	if _, err := service.ListVerifications(ctx, &v1.ListVerificationsRequest{
		Page: 1, PageSize: 20, OrganizationId: &orgStr, SettlementPartyId: &badUUID,
	}); err != biz.ErrVerificationInvalid {
		t.Fatalf("非法 settlement_party_id 错误 = %v, 期望 %v", err, biz.ErrVerificationInvalid)
	}
	if _, err := service.ListVerifications(ctx, &v1.ListVerificationsRequest{
		Page: 1, PageSize: 20, OrganizationId: &orgStr, BillId: &badUUID,
	}); err != biz.ErrVerificationInvalid {
		t.Fatalf("非法 bill_id 错误 = %v, 期望 %v", err, biz.ErrVerificationInvalid)
	}
}

func TestListNettingsBillFilterAndValidation(t *testing.T) {
	org, billID := uuid.New(), uuid.New()
	ctx := biz.WithPrincipal(context.Background(), financeReadPrincipal(org, access.FinanceNettingRead))
	repo := &nettingListRepoStub{}
	service := &SettlementService{nettingUsecase: biz.NewFinanceNettingUsecase(repo, nil, nil)}

	orgStr := org.String()
	billStr := billID.String()
	resp, err := service.ListNettings(ctx, &v1.ListNettingsRequest{
		Page:           1,
		PageSize:       20,
		OrganizationId: &orgStr,
		BillId:         &billStr,
	})
	if err != nil || resp == nil {
		t.Fatalf("ListNettings 失败: %v", err)
	}
	if repo.filter.BillID == nil || *repo.filter.BillID != billID {
		t.Fatalf("期望透传 BillID 过滤参数, 实际=%+v", repo.filter)
	}

	badUUID := "invalid-bill-id"
	if _, err := service.ListNettings(ctx, &v1.ListNettingsRequest{
		Page: 1, PageSize: 20, OrganizationId: &orgStr, BillId: &badUUID,
	}); err != biz.ErrFinanceNettingInvalid {
		t.Fatalf("非法 bill_id 错误 = %v, 期望 %v", err, biz.ErrFinanceNettingInvalid)
	}
}

type feeLedgerListRepoStub struct {
	biz.SettlementRepo
	organizationIDs []uuid.UUID
	filter          biz.FeeLedgerFilter
}

func (s *feeLedgerListRepoStub) ListFeeLedger(_ context.Context, organizationIDs []uuid.UUID, filter biz.FeeLedgerFilter) (*biz.FeeLedgerResult, error) {
	s.organizationIDs = append([]uuid.UUID(nil), organizationIDs...)
	s.filter = filter
	return &biz.FeeLedgerResult{}, nil
}

func TestListFeeLedgerIndependentFiltersAndValidation(t *testing.T) {
	org := uuid.New()
	ctx := biz.WithPrincipal(context.Background(), financeReadPrincipal(org, access.FinanceFeeRead))
	repo := &feeLedgerListRepoStub{}
	service := &SettlementService{usecase: biz.NewSettlementUsecase(repo)}

	orgStr := org.String()
	kw := " 关键词 "
	orderNo := " ORD-1 "
	houseNo := " HBL-1 "
	feeName := " 海运费 "
	invoiceNo := " INV-1 "
	consignee := " 收货甲 "
	shipper := " 发货乙 "
	salesName := " 张三 "
	operatorName := " 李四 "
	vesselName := " COSCO "
	voyageNo := " V001 "

	resp, err := service.ListFeeLedger(ctx, &v1.ListFeeLedgerRequest{
		Page:           1,
		PageSize:       20,
		OrganizationId: &orgStr,
		Keyword:        &kw,
		OrderNo:        &orderNo,
		HouseNo:        &houseNo,
		FeeName:        &feeName,
		InvoiceNo:      &invoiceNo,
		Consignee:      &consignee,
		Shipper:        &shipper,
		SalesName:      &salesName,
		OperatorName:   &operatorName,
		VesselName:     &vesselName,
		VoyageNo:       &voyageNo,
	})
	if err != nil || resp == nil {
		t.Fatalf("ListFeeLedger 失败: %v", err)
	}
	if repo.filter.Keyword != "关键词" ||
		repo.filter.OrderNo != "ORD-1" ||
		repo.filter.HouseNo != "HBL-1" ||
		repo.filter.FeeName != "海运费" ||
		repo.filter.InvoiceNo != "INV-1" ||
		repo.filter.Consignee != "收货甲" ||
		repo.filter.Shipper != "发货乙" ||
		repo.filter.SalesName != "张三" ||
		repo.filter.OperatorName != "李四" ||
		repo.filter.VesselName != "COSCO" ||
		repo.filter.VoyageNo != "V001" {
		t.Fatalf("独立筛选字段未完整透传: %+v", repo.filter)
	}

	tooLong := strings.Repeat("a", 101)
	if _, err := service.ListFeeLedger(ctx, &v1.ListFeeLedgerRequest{
		Page: 1, PageSize: 20, OrganizationId: &orgStr, OrderNo: &tooLong,
	}); err != biz.ErrFinanceLedgerInvalidArgument {
		t.Fatalf("超长 order_no 错误 = %v, 期望 %v", err, biz.ErrFinanceLedgerInvalidArgument)
	}
}
