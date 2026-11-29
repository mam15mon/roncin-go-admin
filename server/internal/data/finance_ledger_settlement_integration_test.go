package data

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	billent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financebill"
	cash "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecashflow"
	verification "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeverification"
	veralloc "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeverificationallocation"
)

func TestFinanceBillCashflowSettlementAggregatesPostgres(t *testing.T) {
	d, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	ctx := context.Background()
	cny, usd, outside := newReportFixture(t, d), newReportFixture(t, d), newReportFixture(t, d)
	d.db.Organization.UpdateOneID(usd.org).SetBaseCurrency("USD").ExecX(ctx)
	yesterday := time.Now().In(biz.ExchangeRateBusinessLocation()).AddDate(0, 0, -1).Format("2006-01-02")
	tomorrow := time.Now().In(biz.ExchangeRateBusinessLocation()).AddDate(0, 0, 1).Format("2006-01-02")
	bill := cny.bill(&yesterday, "30")
	bill = bill.Update().SetCurrency("USD").SetExchangeRate("7.0833").SetBaseCurrencyAmount("212.50000001").SaveX(ctx)
	usdBill := withTestFinanceBillSettlementAccountSnapshot(d.db.FinanceBill.Create().SetCreatedBy(usd.actor), uuid.New(), "USD").
		SetOrganizationID(usd.org).SetBillNo("BILL-USD-" + uuid.NewString()[:8]).SetIdempotencyKey(uuid.NewString()).
		SetDirection(billent.DirectionRECEIVABLE).SetSettlementPartyID(usd.party).SetSettlementPartyName("报表结算单位").
		SetCurrency("USD").SetBaseCurrency("USD").SetExchangeRate("1").SetExchangeRateSource(billent.ExchangeRateSourceSYSTEM).
		SetTotalAmount("100").SetNetAmount("100").SetTaxAmount("0").SetBaseCurrencyAmount("100").SetFeeCount(1).
		SetBillDate("2026-02-01").SetDueDate(tomorrow).SetVersion(1).SaveX(ctx)
	flow := func(f *reportFixture, base, amount, baseAmount string) *ent.FinanceCashflow {
		rate := "7"
		if base == "USD" {
			rate = "1"
		}
		return d.db.FinanceCashflow.Create().SetOrganizationID(f.org).SetFlowNo("FLOW-" + uuid.NewString()[:12]).SetIdempotencyKey(uuid.NewString()).
			SetDirection(cash.DirectionRECEIVABLE).SetSettlementPartyID(f.party).SetSettlementPartyName("报表结算单位").
			SetCurrency("USD").SetAmount(amount).SetExchangeRate(rate).SetExchangeRateSource(cash.ExchangeRateSourceSYSTEM).
			SetExchangeRateDate("2026-02-01").SetBaseCurrency(base).SetBaseAmount(baseAmount).SetTransactionDate("2026-02-01").
			SetOurAccount("测试账户").SetPaymentMethod("银行转账").SetVersion(1).SaveX(ctx)
	}
	cnyFlow, usdFlow := flow(cny, "CNY", "30.00000001", "210.00000007"), flow(usd, "USD", "100", "100")
	verify := func(f *reportFixture, b *ent.FinanceBill, cf *ent.FinanceCashflow, amount, billBase, cashBase string) {
		v := d.db.FinanceVerification.Create().SetOrganizationID(f.org).SetVerificationNo("V-" + uuid.NewString()[:12]).SetIdempotencyKey(uuid.NewString()).
			SetDirection(verification.DirectionRECEIVABLE).SetSettlementPartyID(f.party).SetSettlementPartyName("报表结算单位").
			SetCurrency("USD").SetAmount(amount).SetBaseCurrency(b.BaseCurrency).SetBaseAmount(cashBase).SetBillBaseAmount(billBase).
			SetCashflowBaseAmount(cashBase).SetExchangeGainLoss("0").SetVerificationDate("2026-02-01").SetVersion(1).SaveX(ctx)
		d.db.FinanceVerificationAllocation.Create().SetVerificationID(v.ID).SetCashflowID(cf.ID).SetBillID(b.ID).
			SetCashflowNo(cf.FlowNo).SetBillNo(b.BillNo).SetAmount(amount).SetBillBaseAmount(billBase).SetCashflowBaseAmount(cashBase).SetExchangeGainLoss("0").SaveX(ctx)
	}
	verify(cny, bill, cnyFlow, "1", "7.00000001", "7.10000001")
	verify(cny, bill, cnyFlow, "2", "14.50000001", "14.30000001")
	verify(usd, usdBill, usdFlow, "20", "20", "20")
	// 同一账单上两笔核销与两笔对冲不得相乘，本位币使用各自实际快照而非头汇率乘余额。
	_, firstNetting := cny.netting(bill, "3")
	firstNetting.Update().SetBaseCurrencyAmount("21.25").ExecX(ctx)
	_, secondNetting := cny.netting(bill, "4")
	secondNetting.Update().SetBaseCurrencyAmount("28.5").ExecX(ctx)
	// 当前公司内未命中币种条件、范围外公司的巨大金额均不得进入分摊扣减。
	excluded := cny.bill(&yesterday, "99999")
	cny.verification(excluded, "999")
	outsideBill := outside.bill(&yesterday, "99999")
	outside.verification(outsideBill, "999")
	outside.netting(outsideBill, "999")
	scope := []uuid.UUID{cny.org, usd.org}
	for _, page := range []int{1, 2} {
		bills, err := NewFinanceBillRepo(d).List(ctx, scope, biz.FinanceBillFilter{Page: page, PageSize: 1, Currency: "USD", Keyword: "报表结算单位"})
		if err != nil {
			t.Fatal(err)
		}
		if bills.Total != 2 || bills.MatchedSummary.Count != 2 || len(bills.Items) != 1 {
			t.Fatalf("完整筛选汇总不得依赖分页或越过公司范围: %+v", bills)
		}
		assertFinanceBillBaseCurrencyAmount(t, bills.Summary.AmountsByBaseCurrency, "CNY", "212.50000001", "0", "141.24999999", "141.24999999")
		assertFinanceBillBaseCurrencyAmount(t, bills.Summary.AmountsByBaseCurrency, "USD", "100", "0", "80", "0")
		flows, err := NewFinanceCashflowRepo(d).ListScoped(ctx, scope, biz.FinanceCashflowFilter{Page: page, PageSize: 1, Currency: "USD", Keyword: "报表结算单位", OnlyUnverified: true})
		if err != nil {
			t.Fatal(err)
		}
		if flows.Total != 2 || flows.MatchedSummary.Count != 2 || len(flows.Items) != 1 {
			t.Fatalf("资金筛选汇总不得依赖分页或越过公司范围: %+v", flows)
		}
		assertFinanceBaseCurrencyAmount(t, flows.Summary.AmountsByBaseCurrency, "CNY", "210.00000007", "0", "188.60000005")
		assertFinanceBaseCurrencyAmount(t, flows.Summary.AmountsByBaseCurrency, "USD", "100", "0", "80")
	}
	filtered, err := NewFinanceBillRepo(d).List(ctx, scope, biz.FinanceBillFilter{Page: 1, PageSize: 1, Currency: "USD", OnlyOverdue: true, SettlementPartyID: &cny.party})
	if err != nil || filtered.Total != 1 {
		t.Fatalf("逾期与结算单位条件必须用于全部汇总: %+v %v", filtered, err)
	}
	assertFinanceBillBaseCurrencyAmount(t, filtered.Summary.AmountsByBaseCurrency, "CNY", "212.50000001", "0", "141.24999999", "141.24999999")
	// 原币仍有余额而本位币分摊高于账单快照时，逾期汇总沿既有口径钳零。
	firstNetting.Update().SetBaseCurrencyAmount("999").ExecX(ctx)
	clamped, err := NewFinanceBillRepo(d).List(ctx, []uuid.UUID{cny.org}, biz.FinanceBillFilter{Page: 1, PageSize: 1, Currency: "USD"})
	if err != nil {
		t.Fatal(err)
	}
	assertFinanceBillBaseCurrencyAmount(t, clamped.Summary.AmountsByBaseCurrency, "CNY", "212.50000001", "0", "-836.50000001", "0")
}

func TestFinanceBillCashflowReadSnapshotPostgres(t *testing.T) {
	for _, kind := range []string{"账单", "流水"} {
		t.Run(kind, func(t *testing.T) {
			d, cleanup := getIntegrationData(t)
			t.Cleanup(cleanup)
			ctx := context.Background()
			f := newReportFixture(t, d)
			bill := f.bill(nil, "100")
			v, _ := f.verification(bill, "20")
			var changed atomic.Bool
			interceptor := ent.InterceptFunc(func(next ent.Querier) ent.Querier {
				return ent.QuerierFunc(func(readCtx context.Context, query ent.Query) (ent.Value, error) {
					current, ok := transactionFromContext(readCtx)
					if !ok || !current.readSnapshot {
						t.Fatal("列表必须建立或复用只读快照")
					}
					value, err := next.Query(readCtx, query)
					if err == nil && changed.CompareAndSwap(false, true) {
						// 第一次 SELECT 已固定快照，另一连接删除分摊及核销；本次列表须保留旧事实。
						_, err = d.db.FinanceVerificationAllocation.Delete().Where(veralloc.VerificationIDEQ(v.ID)).Exec(ctx)
						if err == nil {
							err = d.db.FinanceVerification.DeleteOneID(v.ID).Exec(ctx)
						}
					}
					return value, err
				})
			})
			if kind == "账单" {
				d.db.FinanceBill.Intercept(interceptor)
			} else {
				d.db.FinanceCashflow.Intercept(interceptor)
			}
			read := func(readCtx context.Context, want string) error {
				if kind == "账单" {
					got, err := NewFinanceBillRepo(d).List(readCtx, []uuid.UUID{f.org}, biz.FinanceBillFilter{Page: 1, PageSize: 1})
					if err != nil {
						return err
					}
					assertFinanceBaseCurrencyAmount(t, got.Summary.AmountsByBaseCurrency, "CNY", "100", "0", want)
					if got.Total != 1 || len(got.Items) != 1 || got.Items[0].UnverifiedAmount.String() != want {
						t.Fatalf("账单行与汇总必须沿相同快照: %+v", got)
					}
				} else {
					got, err := NewFinanceCashflowRepo(d).List(readCtx, f.org, biz.FinanceCashflowFilter{Page: 1, PageSize: 1})
					if err != nil {
						return err
					}
					wantFlow := "0"
					if want == "100" {
						wantFlow = "20"
					}
					assertFinanceBaseCurrencyAmount(t, got.Summary.AmountsByBaseCurrency, "CNY", "20", "0", wantFlow)
					if got.Total != 1 || len(got.Items) != 1 || got.Items[0].UnverifiedAmount.String() != wantFlow {
						t.Fatalf("资金行与汇总必须沿相同快照: %+v", got)
					}
				}
				return nil
			}
			if err := read(ctx, "80"); err != nil {
				t.Fatal(err)
			}
			if !changed.Load() {
				t.Fatal("未触发真实并发窗口")
			}
			// 已有只读快照须复用，不能另启事务。
			if err := d.withReadSnapshot(ctx, func(readCtx context.Context) error { return read(readCtx, "100") }); err != nil {
				t.Fatal(err)
			}
			// 写事务内不能误称 REPEATABLE READ；返回错误且不暴露列表结果。
			err := d.WithinTransaction(ctx, func(writeCtx context.Context) error {
				if kind == "账单" {
					got, err := NewFinanceBillRepo(d).List(writeCtx, []uuid.UUID{f.org}, biz.FinanceBillFilter{Page: 1, PageSize: 1})
					if got != nil {
						t.Fatal("错误时不应返回列表")
					}
					return err
				}
				got, err := NewFinanceCashflowRepo(d).List(writeCtx, f.org, biz.FinanceCashflowFilter{Page: 1, PageSize: 1})
				if got != nil {
					t.Fatal("错误时不应返回列表")
				}
				return err
			})
			if !errors.Is(err, errReadSnapshotRequired) {
				t.Fatalf("写事务读取必须显式拒绝: %v", err)
			}
		})
	}
}
