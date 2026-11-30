package data

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	cash "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecashflow"
	verification "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeverification"
	allocation "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeverificationallocation"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/numberrule"
	"github.com/shopspring/decimal"
)

func TestVerificationDeleteLatestSettlementPostgres(t *testing.T) {
	data, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	f := newVerificationPostgresFixture(t, data)
	ctx := context.Background()
	uc := f.newUsecase(NewVerificationRepo(data), NewExchangeRateRepo(data))
	first, err := uc.Create(ctx, f.organizationID, f.actorID, f.input("first"))
	if err != nil {
		t.Fatal(err)
	}
	second, err := uc.Create(ctx, f.organizationID, f.actorID, f.input("second"))
	if err != nil {
		t.Fatal(err)
	}
	if err := uc.Delete(ctx, f.organizationID, f.actorID, first.ID, first.Version); err == nil {
		t.Fatal("存在更晚结算时不能删除")
	}
	before, err := NewVerificationRepo(data).Get(ctx, f.organizationID, first.ID)
	if err != nil || before.CanDelete {
		t.Fatalf("最早核销应置灰: %+v %v", before, err)
	}
	if err := uc.Delete(ctx, f.organizationID, f.actorID, second.ID, second.Version+1); err == nil {
		t.Fatal("旧版本应拒绝且保留记录")
	}
	if err := uc.Delete(ctx, f.organizationID, f.actorID, second.ID, second.Version); err != nil {
		t.Fatal(err)
	}
	if exists := data.db.FinanceVerification.Query().Where(verification.IDEQ(second.ID)).ExistX(ctx); exists {
		t.Fatal("核销头未删除")
	}
	if exists := data.db.FinanceVerificationAllocation.Query().Where(allocation.VerificationIDEQ(second.ID)).ExistX(ctx); exists {
		t.Fatal("分摊未删除")
	}
	flow, err := NewFinanceCashflowRepo(data).Get(ctx, f.organizationID, f.cashflowID)
	if err != nil || !flow.UnverifiedAmount.Equal(decimal.NewFromInt(60)) {
		t.Fatalf("删除后应释放40且保留流水: %+v %v", flow, err)
	}
	if err := uc.Delete(ctx, f.organizationID, f.actorID, first.ID, first.Version); err != nil {
		t.Fatal(err)
	}
	remaining, err := NewFinanceCashflowRepo(data).Get(ctx, f.organizationID, f.cashflowID)
	if err != nil || !remaining.UnverifiedAmount.Equal(decimal.NewFromInt(100)) {
		t.Fatalf("全部删除后资金应全额可用: %+v %v", remaining, err)
	}
}

func TestVerificationSharedCashflowAllocationAndDeletionPostgres(t *testing.T) {
	d, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	ctx := context.Background()
	f := newReportFixture(t, d)
	d.db.NumberRule.Create().SetOrganizationID(f.org).SetDocumentType(numberrule.DocumentTypeWriteOff).
		SetPrefix("WO-").SetDateFormat(numberrule.DateFormatNone).SetSequenceLength(4).SetResetPolicy(numberrule.ResetPolicyNever).SetEnabled(true).SaveX(ctx)
	flow := d.db.FinanceCashflow.Create().SetOrganizationID(f.org).SetFlowNo("FLOW-SHARED").SetIdempotencyKey(uuid.NewString()).
		SetDirection(cash.DirectionRECEIVABLE).SetSettlementPartyID(f.party).SetSettlementPartyName("测试结算单位").
		SetCurrency("USD").SetAmount("0.00000003").SetExchangeRate("0.6667").SetExchangeRateSource(cash.ExchangeRateSourceMANUAL).
		SetExchangeRateDate("2026-02-01").SetBaseCurrency("CNY").SetBaseAmount("0.00000002").
		SetTransactionDate("2026-02-01").SetOurAccount("测试账户").SetPaymentMethod("银行转账").SaveX(ctx)
	repo := NewVerificationRepo(d)
	uc := biz.NewVerificationUsecase(repo, biz.NewExchangeRateUsecase(NewExchangeRateRepo(d), nil), d, nil)
	var rows []*biz.FinanceVerification
	var sum decimal.Decimal
	for i, want := range []string{"0.00000001", "0.00000000", "0.00000001"} {
		bill := f.bill(nil, "0.00000001").Update().SetCurrency("USD").SetSettlementAccountCurrency("USD").SaveX(ctx)
		addTestBillInvoice(t, d, bill, "0.00000001", f.actor)
		item, err := uc.Create(ctx, f.org, f.actor, biz.CreateVerificationInput{
			IdempotencyKey: uuid.NewString(), VerificationDate: "2026-02-01",
			Allocations: []*biz.VerificationAllocation{{BillID: bill.ID, CashflowID: flow.ID, Amount: decimal.New(1, -8)}},
		})
		if err != nil || item.CashflowBaseAmount.StringFixed(8) != want {
			t.Fatalf("第 %d 笔分摊应为 %s: %+v %v", i+1, want, item, err)
		}
		if got := d.db.FinanceBill.GetX(ctx, bill.ID).Version; got != bill.Version+1 {
			t.Fatalf("核销未推进账单版本: %d", got)
		}
		sum = sum.Add(item.CashflowBaseAmount)
		rows = append(rows, item)
	}
	if !sum.Equal(decimal.New(2, -8)) {
		t.Fatalf("共享流水本位币分摊未守恒: %s", sum)
	}
	first, last := rows[0], rows[2]
	filter := biz.VerificationFilter{Page: 1, PageSize: 1, BillID: &first.Allocations[0].BillID}
	list, err := repo.List(ctx, f.org, filter)
	if err != nil || list.Total != 1 || list.Items[0].CanDelete ||
		!strings.Contains(list.Items[0].DeleteBlockedReason, last.VerificationNo) {
		t.Fatalf("仅筛选早笔账单仍须看到共享流水阻断原因: %+v %v", list, err)
	}
	if err := uc.Delete(ctx, f.org, f.actor, first.ID, first.Version); !errors.Is(err, biz.ErrVerificationDeleteBlocked) {
		t.Fatalf("共享流水上的早笔核销应阻止删除: %v", err)
	}
	for i := len(rows) - 1; i >= 0; i-- {
		item := rows[i]
		if err := uc.Delete(ctx, f.org, f.actor, item.ID, item.Version); err != nil {
			t.Fatal(err)
		}
		if got := d.db.FinanceBill.GetX(ctx, item.Allocations[0].BillID).Version; got != 3 {
			t.Fatalf("删除核销后账单版本应推进到 3，实际 %d", got)
		}
	}
	released, err := NewFinanceCashflowRepo(d).Get(ctx, f.org, flow.ID)
	if err != nil || !released.UnverifiedAmount.Equal(decimal.New(3, -8)) {
		t.Fatalf("倒序删除后流水余额未恢复: %+v %v", released, err)
	}
}
