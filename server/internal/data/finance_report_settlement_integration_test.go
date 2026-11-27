package data

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	billent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financebill"
	cash "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecashflow"
	allocation "github.com/roncin/roncin-go-admin/server/internal/data/ent/financenettingallocation"
	verification "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeverification"
	veralloc "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeverificationallocation"
)

func (f *reportFixture) verification(bill *ent.FinanceBill, amount string) (*ent.FinanceVerification, *ent.FinanceVerificationAllocation) {
	ctx := context.Background()
	flow := f.cashflow(cash.DirectionRECEIVABLE, "2026-02-01", amount)
	v := f.d.db.FinanceVerification.Create().SetOrganizationID(f.org).SetVerificationNo("V-" + uuid.NewString()[:12]).SetIdempotencyKey(uuid.NewString()).SetDirection(verification.DirectionRECEIVABLE).SetSettlementPartyID(f.party).SetSettlementPartyName("报表结算单位").SetCurrency("CNY").SetAmount(amount).SetBaseCurrency("CNY").SetBaseAmount(amount).SetBillBaseAmount(amount).SetCashflowBaseAmount(amount).SetExchangeGainLoss("0").SetVerificationDate("2026-02-01").SetVersion(1).SaveX(ctx)
	a := f.d.db.FinanceVerificationAllocation.Create().SetVerificationID(v.ID).SetCashflowID(flow.ID).SetBillID(bill.ID).SetCashflowNo(flow.FlowNo).SetBillNo(bill.BillNo).SetAmount(amount).SetBillBaseAmount(amount).SetCashflowBaseAmount(amount).SetExchangeGainLoss("0").SaveX(ctx)
	return v, a
}
func (f *reportFixture) netting(bill *ent.FinanceBill, amount string) (*ent.FinanceNetting, *ent.FinanceNettingAllocation) {
	ctx := context.Background()
	builder := f.d.db.FinanceNetting.Create().SetOrganizationID(f.org).SetNettingNo("N-" + uuid.NewString()[:12]).SetIdempotencyKey(uuid.NewString()).SetRequestHash(strings.Repeat("a", 64)).SetSettlementPartyID(f.party).SetSettlementPartyName("报表结算单位").SetCurrency("CNY").SetAmount(amount).SetBaseCurrency("CNY").SetBaseCurrencyAmount(amount).SetPayableBaseAmount(amount).SetExchangeGainLoss("0").SetVersion(1)
	builder.SetEffectiveAt(time.Now())
	n := builder.SaveX(ctx)
	a := f.d.db.FinanceNettingAllocation.Create().SetNettingID(n.ID).SetBillID(bill.ID).SetBillNo(bill.BillNo).SetDirection(allocation.DirectionRECEIVABLE).SetAmount(amount).SetBaseCurrencyAmount(amount).SaveX(ctx)
	return n, a
}

func TestFinanceReportCurrentSettlementPostgres(t *testing.T) {
	d, cleanup := getIntegrationData(t)
	defer cleanup()
	ctx := context.Background()
	f := newReportFixture(t, d)
	due := "2026-10-01"
	bill := f.bill(&due, "1000")
	v1, _ := f.verification(bill, "100")
	f.verification(bill, "200")
	n1, na1 := f.netting(bill, "50")
	f.netting(bill, "100")
	repo := NewFinanceReportRepo(d)
	now := time.Date(2026, 11, 14, 0, 0, 0, 0, biz.ExchangeRateBusinessLocation())
	filter := biz.FinanceReportFilter{Page: 1, PageSize: 20}
	aging, err := repo.Aging(ctx, f.org, filter, false, now)
	if err != nil {
		t.Fatal(err)
	}
	if aging.Items[0].Balance.String() != "550" || aging.Items[0].SettledAmount.String() != "450" || aging.NativeTotals[0].Days3160.String() != "550" {
		t.Fatalf("多核销与多对冲不得放大金额: %#v", aging)
	}
	cashReport, err := repo.Cashflow(ctx, f.org, filter, false)
	if err != nil {
		t.Fatal(err)
	}
	if cashReport.NativeTotals[0].ReceivableAmount.String() != "300" {
		t.Fatal("实际收款应按现有流水统计")
	}
	d.db.FinanceVerificationAllocation.Delete().Where(veralloc.VerificationIDEQ(v1.ID)).ExecX(ctx)
	d.db.FinanceVerification.DeleteOneID(v1.ID).ExecX(ctx)
	d.db.FinanceNettingAllocation.DeleteOneID(na1.ID).ExecX(ctx)
	d.db.FinanceNetting.DeleteOneID(n1.ID).ExecX(ctx)
	aging, err = repo.Aging(ctx, f.org, filter, false, now)
	if err != nil || aging.Items[0].Balance.String() != "700" {
		t.Fatalf("删除后恢复真实账单余额: %#v %v", aging, err)
	}
	cashReport, err = repo.Cashflow(ctx, f.org, filter, false)
	if err != nil || cashReport.NativeTotals[0].ReceivableAmount.String() != "300" {
		t.Fatalf("删除核销后实际收款保持: %#v %v", cashReport, err)
	}
}

func TestFinanceReportReadSnapshotPostgres(t *testing.T) {
	d, cleanup := getIntegrationData(t)
	defer cleanup()
	ctx := context.Background()
	f := newReportFixture(t, d)
	flow := f.cashflow(cash.DirectionRECEIVABLE, "2026-02-01", "1000")
	repo := NewFinanceReportRepo(d)
	filter := biz.FinanceReportFilter{Page: 1, PageSize: 20}
	// 报表读取可合并外层一致快照。首次真实SELECT建立快照后，另一连接提交删除；
	// 后续行、完整合计仍须沿相同快照，不能经池直连到刚提交的新事实。
	err := d.withReadSnapshot(ctx, func(snapshotCtx context.Context) error {
		client, err := d.client(snapshotCtx)
		if err != nil {
			return err
		}
		if _, err := financeReportScan[reportCountRow](snapshotCtx, client, "SELECT COUNT(*) AS total FROM finance_cashflows WHERE organization_id=$1", []any{f.org}); err != nil {
			return err
		}
		if err := d.db.FinanceCashflow.DeleteOneID(flow.ID).Exec(ctx); err != nil {
			return err
		}
		report, err := repo.Cashflow(snapshotCtx, f.org, filter, false)
		if err != nil {
			return err
		}
		if report.Total != 1 || len(report.Items) != 1 || report.BaseTotals[0].ReceivableAmount.String() != "1000" {
			t.Fatalf("同一快照不得混入删除后的新事实: %#v", report)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	latest, err := repo.Cashflow(ctx, f.org, filter, false)
	if err != nil || latest.Total != 0 || len(latest.Items) != 0 || len(latest.BaseTotals) != 0 {
		t.Fatalf("下一次查询须读取新事实: %#v %v", latest, err)
	}
}

func TestFinanceReportAgingUsesBillBaseCurrencyBalancePostgres(t *testing.T) {
	d, cleanup := getIntegrationData(t)
	defer cleanup()
	ctx := context.Background()
	f := newReportFixture(t, d)
	due := "2026-10-01"
	// 多汇率合单账单：30 USD 合计 212.50 CNY（加权汇率 7.0833 ≠ 212.50/30）。
	bill := withTestFinanceBillSettlementAccountSnapshot(d.db.FinanceBill.Create().SetCreatedBy(f.actor), uuid.New(), "USD").
		SetOrganizationID(f.org).SetBillNo("BILL-MIX-" + uuid.NewString()[:8]).SetIdempotencyKey(uuid.NewString()).
		SetDirection(billent.DirectionRECEIVABLE).SetSettlementPartyID(f.party).SetSettlementPartyName("多汇率客户").
		SetCurrency("USD").SetBaseCurrency("CNY").SetExchangeRate("7.08330000").
		SetExchangeRateSource(billent.ExchangeRateSourceDERIVED).SetTotalAmount("30.00000000").
		SetNetAmount("30.00000000").SetTaxAmount("0").SetBaseCurrencyAmount("212.50000000").
		SetFeeCount(2).SetBillDate("2026-10-01").SetDueDate(due).SetVersion(1).SaveX(ctx)
	flow := d.db.FinanceCashflow.Create().SetOrganizationID(f.org).SetFlowNo("FLOW-MIX-" + uuid.NewString()[:8]).
		SetIdempotencyKey(uuid.NewString()).SetDirection(cash.DirectionRECEIVABLE).SetSettlementPartyID(f.party).
		SetSettlementPartyName("多汇率客户").SetCurrency("USD").SetAmount("15.00000000").
		SetExchangeRate("7.10000000").SetExchangeRateSource(cash.ExchangeRateSourceWEEKLY).SetExchangeRateDate("2026-10-01").
		SetBaseCurrency("CNY").SetBaseAmount("106.50000000").SetTransactionDate("2026-10-01").
		SetOurAccount("测试账户").SetPaymentMethod("银行转账").SetVersion(1).SaveX(ctx)
	v := d.db.FinanceVerification.Create().SetOrganizationID(f.org).SetVerificationNo("V-MIX-" + uuid.NewString()[:8]).
		SetIdempotencyKey(uuid.NewString()).SetDirection(verification.DirectionRECEIVABLE).SetSettlementPartyID(f.party).
		SetSettlementPartyName("多汇率客户").SetCurrency("USD").SetAmount("15.00000000").
		SetBaseCurrency("CNY").SetBaseAmount("106.50000000").SetBillBaseAmount("106.25000000").
		SetCashflowBaseAmount("106.50000000").SetExchangeGainLoss("0.25000000").SetVerificationDate("2026-10-02").SetVersion(1).SaveX(ctx)
	d.db.FinanceVerificationAllocation.Create().SetVerificationID(v.ID).SetCashflowID(flow.ID).SetBillID(bill.ID).
		SetCashflowNo(flow.FlowNo).SetBillNo(bill.BillNo).SetAmount("15.00000000").
		SetBillBaseAmount("106.25000000").SetCashflowBaseAmount("106.50000000").SetExchangeGainLoss("0.25000000").SaveX(ctx)

	repo := NewFinanceReportRepo(d)
	now := time.Date(2026, 11, 14, 0, 0, 0, 0, biz.ExchangeRateBusinessLocation())
	aging, err := repo.Aging(ctx, f.org, biz.FinanceReportFilter{Page: 1, PageSize: 20}, false, now)
	if err != nil {
		t.Fatal(err)
	}
	if len(aging.Items) != 1 || aging.Items[0].BaseBalance.StringFixed(2) != "106.25" {
		t.Fatalf("多汇率账单未清本位币应等于 212.50 - 106.25 = 106.25，实际 %#v", aging.Items)
	}
}
