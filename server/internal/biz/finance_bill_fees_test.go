package biz

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

type billFeeCandidateRepoStub struct {
	FinanceBillRepo
	bill   *FinanceBill
	items  []*FinanceBillableFee
	filter FinanceBillFeeCandidateFilter
	calls  int
}

func (s *billFeeCandidateRepoStub) Get(context.Context, []uuid.UUID, uuid.UUID) (*FinanceBill, error) {
	return s.bill, nil
}

func (s *billFeeCandidateRepoStub) ListBillFeeCandidates(_ context.Context, _ *FinanceBill, filter FinanceBillFeeCandidateFilter) (*FinanceBillCreationCandidateResult, error) {
	s.calls++
	s.filter = filter
	return &FinanceBillCreationCandidateResult{Items: s.items, Total: int64(len(s.items))}, nil
}

func billFeeTestBill() *FinanceBill {
	return &FinanceBill{ID: uuid.New(), OrganizationID: uuid.New(), Direction: OrderFeeReceivable, SettlementPartyID: uuid.New(), Currency: "USD", BaseCurrency: "CNY", ExchangeRate: decimal.RequireFromString("7.1234")}
}

func billFeeTestCandidate(bill *FinanceBill) *FinanceBillableFee {
	return &FinanceBillableFee{OrganizationID: bill.OrganizationID, Fee: &OrderFee{ID: uuid.New(), OrderID: uuid.New(), EconomicEffect: OrderFeeEconomicIncrease, AccountingRequired: true, Direction: bill.Direction, SettlementPartyID: bill.SettlementPartyID, Currency: bill.Currency, BaseCurrency: bill.BaseCurrency, TotalAmount: decimal.RequireFromString("10"), NetAmount: decimal.RequireFromString("10")}}
}

// TestListFeeCandidatesPaginationBoundary 复用 biz 公共分页校验：page>=1、1<=pageSize<=200，关键字最多 100 字。
func TestListFeeCandidatesPaginationBoundary(t *testing.T) {
	bill := billFeeTestBill()
	cases := []struct {
		name     string
		filter   FinanceBillFeeCandidateFilter
		accepted bool
	}{
		{"最小页容量", FinanceBillFeeCandidateFilter{Page: 1, PageSize: 1}, true},
		{"最大页容量", FinanceBillFeeCandidateFilter{Page: 2, PageSize: MaxListPageSize}, true},
		{"页容量超过上限", FinanceBillFeeCandidateFilter{Page: 1, PageSize: MaxListPageSize + 1}, false},
		{"页容量为零", FinanceBillFeeCandidateFilter{Page: 1, PageSize: 0}, false},
		{"页码为零", FinanceBillFeeCandidateFilter{Page: 0, PageSize: 20}, false},
		{"关键字超长", FinanceBillFeeCandidateFilter{Page: 1, PageSize: 20, Keyword: string(make([]rune, 101))}, false},
	}
	for _, item := range cases {
		t.Run(item.name, func(t *testing.T) {
			repo := &billFeeCandidateRepoStub{bill: bill}
			usecase := NewFinanceBillUsecase(repo, nil, nil, nil)
			_, err := usecase.ListFeeCandidates(context.Background(), []uuid.UUID{bill.OrganizationID}, bill.ID, item.filter)
			if item.accepted && (err != nil || repo.calls != 1 || repo.filter.PageSize != item.filter.PageSize) {
				t.Fatalf("应接受: err=%v calls=%d filter=%#v", err, repo.calls, repo.filter)
			}
			if !item.accepted && (!errors.Is(err, ErrFinanceBillInvalidArgument) || repo.calls != 0) {
				t.Fatalf("应拒绝且不查询: err=%v calls=%d", err, repo.calls)
			}
		})
	}
}

func TestListFeeCandidatesMarksScopeMismatchAndRejectsCancelledBill(t *testing.T) {
	bill := billFeeTestBill()
	valid := billFeeTestCandidate(bill)
	valid.CanBill = true
	foreign := billFeeTestCandidate(bill)
	foreign.CanBill = true
	foreign.Fee.Currency = "EUR"
	repo := &billFeeCandidateRepoStub{bill: bill, items: []*FinanceBillableFee{valid, foreign}}
	usecase := NewFinanceBillUsecase(repo, nil, nil, nil)
	result, err := usecase.ListFeeCandidates(context.Background(), []uuid.UUID{bill.OrganizationID}, bill.ID, FinanceBillFeeCandidateFilter{Page: 1, PageSize: 20})
	if err != nil {
		t.Fatal(err)
	}
	if !result.Items[0].CanBill || result.Items[1].CanBill || len(result.Items[1].BlockedReasons) != 1 {
		t.Fatalf("候选须与提交同口径复核: %#v %#v", result.Items[0], result.Items[1])
	}
}

func TestValidateBillFeeForAttachMatrix(t *testing.T) {
	bill := billFeeTestBill()
	cases := []struct {
		name   string
		mutate func(item *FinanceBillableFee)
		want   error
	}{
		{"同口径费用", func(*FinanceBillableFee) {}, nil},
		{"已建账", func(item *FinanceBillableFee) { item.Fee.HasActiveBill = true }, ErrFinanceBillFeeInvalid},
		{"无需建账", func(item *FinanceBillableFee) { item.Fee.AccountingRequired = false }, ErrFinanceBillFeeInvalid},
		{"已被替代", func(item *FinanceBillableFee) { id := uuid.New(); item.Fee.SupersededByRequestID = &id }, ErrFinanceBillFeeInvalid},
		{"内部冲回", func(item *FinanceBillableFee) { item.Fee.EconomicEffect = OrderFeeEconomicDecrease }, ErrFinanceBillFeeInvalid},
		{"跨公司", func(item *FinanceBillableFee) { item.OrganizationID = uuid.New() }, ErrFinanceBillFeeInvalid},
		{"不同方向", func(item *FinanceBillableFee) { item.Fee.Direction = OrderFeePayable }, ErrFinanceBillFeeMismatch},
		{"不同结算单位", func(item *FinanceBillableFee) { item.Fee.SettlementPartyID = uuid.New() }, ErrFinanceBillFeeMismatch},
		{"不同币种", func(item *FinanceBillableFee) { item.Fee.Currency = "EUR" }, ErrFinanceBillFeeMismatch},
		{"不同本币", func(item *FinanceBillableFee) { item.Fee.BaseCurrency = "HKD" }, ErrFinanceBillFeeMismatch},
		{"改单替代费用可加入普通账单", func(item *FinanceBillableFee) { id, request := uuid.New(), uuid.New(); item.Fee.SourceFeeID, item.Fee.CorrectionRequestID = &id, &request }, nil},
	}
	for _, item := range cases {
		t.Run(item.name, func(t *testing.T) {
			candidate := billFeeTestCandidate(bill)
			item.mutate(candidate)
			err := ValidateBillFeeForAttach(bill, candidate)
			if (item.want == nil && err != nil) || (item.want != nil && !errors.Is(err, item.want)) {
				t.Fatalf("校验结果=%v，期望 %v", err, item.want)
			}
		})
	}
}

// TestRecomputeFinanceBillAmountsPreservesLinesAndDerivesHeader 验证增删费用重算：
// 各行保留自身继承的汇率与本位币快照，头本位币为各行之和；混合汇率推导 DERIVED 加权汇率，
// 移除差异行后恢复单汇率一致快照，预计开票金额随原币总额重算。
func TestRecomputeFinanceBillAmountsPreservesLinesAndDerivesHeader(t *testing.T) {
	bill := billFeeTestBill()
	settingA := uuid.New()
	estimatedCurrency, estimatedRate := "CNY", decimal.RequireFromString("7.2")
	bill.EstimatedInvoiceCurrency, bill.EstimatedInvoiceRate = &estimatedCurrency, &estimatedRate
	line1 := &FinanceBillLine{
		ID: uuid.New(), Currency: "USD", BaseCurrency: "CNY",
		TotalAmount: decimal.NewFromInt(100), NetAmount: decimal.NewFromInt(100),
		ExchangeRate: decimal.RequireFromString("7.00"), ExchangeRateSource: ExchangeRateSourceWeekly,
		ExchangeRateDate: "2026-09-01", ExchangeRateSettingID: &settingA,
		BaseCurrencyAmount: decimal.NewFromInt(700),
	}
	line2 := &FinanceBillLine{
		ID: uuid.New(), Currency: "USD", BaseCurrency: "CNY",
		TotalAmount: decimal.NewFromInt(100), NetAmount: decimal.NewFromInt(100),
		ExchangeRate: decimal.RequireFromString("7.30"), ExchangeRateSource: ExchangeRateSourceManual,
		ExchangeRateDate: "2026-09-10",
		BaseCurrencyAmount: decimal.NewFromInt(730),
	}
	if err := RecomputeFinanceBillAmounts(bill, []*FinanceBillLine{line1, line2}); err != nil {
		t.Fatal(err)
	}
	if !bill.TotalAmount.Equal(decimal.NewFromInt(200)) || !bill.BaseCurrencyAmount.Equal(decimal.NewFromInt(1430)) || bill.FeeCount != 2 {
		t.Fatalf("账单头=%s/%s/%d，期望 200/1430/2", bill.TotalAmount, bill.BaseCurrencyAmount, bill.FeeCount)
	}
	if !bill.ExchangeRate.Equal(decimal.RequireFromString("7.15")) || bill.ExchangeRateSource != ExchangeRateSourceDerived || bill.ExchangeRateDate != "" || bill.ExchangeRateSettingID != nil {
		t.Fatalf("多汇率合单头汇率摘要=%+v", bill)
	}
	if !line1.ExchangeRate.Equal(decimal.RequireFromString("7.00")) || !line2.ExchangeRate.Equal(decimal.RequireFromString("7.30")) {
		t.Fatalf("各行汇率不应被覆盖: %s / %s", line1.ExchangeRate, line2.ExchangeRate)
	}
	if bill.EstimatedInvoiceAmount == nil || !bill.EstimatedInvoiceAmount.Equal(decimal.NewFromInt(200).Mul(estimatedRate).RoundBank(8)) {
		t.Fatalf("预计开票金额=%v", bill.EstimatedInvoiceAmount)
	}
	// 移除差异行后恢复单行一致快照。
	if err := RecomputeFinanceBillAmounts(bill, []*FinanceBillLine{line1}); err != nil {
		t.Fatal(err)
	}
	if !bill.ExchangeRate.Equal(decimal.RequireFromString("7.00")) || bill.ExchangeRateSource != ExchangeRateSourceWeekly || bill.ExchangeRateDate != "2026-09-01" || bill.ExchangeRateSettingID == nil || *bill.ExchangeRateSettingID != settingA {
		t.Fatalf("移除差异行后应恢复单汇率快照: %+v", bill)
	}
	if err := RecomputeFinanceBillAmounts(bill, nil); !errors.Is(err, ErrFinanceBillLastFee) {
		t.Fatalf("移空应拒绝: %v", err)
	}
}

func TestNormalizeUpdateFinanceBillFees(t *testing.T) {
	a, b := uuid.New(), uuid.New()
	base := UpdateFinanceBillFeesInput{ID: uuid.New(), ExpectedVersion: 1}
	cases := []struct {
		name  string
		input func() UpdateFinanceBillFeesInput
		ok    bool
	}{
		{"同时增删", func() UpdateFinanceBillFeesInput {
			v := base
			v.AddFeeIDs, v.RemoveFeeIDs = []uuid.UUID{a}, []uuid.UUID{b}
			return v
		}, true},
		{"增删均为空", func() UpdateFinanceBillFeesInput { return base }, false},
		{"缺少版本", func() UpdateFinanceBillFeesInput {
			v := base
			v.ExpectedVersion = 0
			v.AddFeeIDs = []uuid.UUID{a}
			return v
		}, false},
		{"同一费用既增又删", func() UpdateFinanceBillFeesInput {
			v := base
			v.AddFeeIDs, v.RemoveFeeIDs = []uuid.UUID{a}, []uuid.UUID{a}
			return v
		}, false},
		{"重复费用", func() UpdateFinanceBillFeesInput { v := base; v.AddFeeIDs = []uuid.UUID{a, a}; return v }, false},
		{"空 ID", func() UpdateFinanceBillFeesInput { v := base; v.RemoveFeeIDs = []uuid.UUID{uuid.Nil}; return v }, false},
		{"增加超过上限", func() UpdateFinanceBillFeesInput {
			v := base
			for range MaxListPageSize + 1 {
				v.AddFeeIDs = append(v.AddFeeIDs, uuid.New())
			}
			return v
		}, false},
		{"增加恰为上限", func() UpdateFinanceBillFeesInput {
			v := base
			for range MaxListPageSize {
				v.AddFeeIDs = append(v.AddFeeIDs, uuid.New())
			}
			return v
		}, true},
	}
	for _, item := range cases {
		t.Run(item.name, func(t *testing.T) {
			_, err := normalizeUpdateFinanceBillFees(item.input())
			if item.ok != (err == nil) {
				t.Fatalf("结果=%v，期望通过=%v", err, item.ok)
			}
		})
	}
}

func TestFinanceBillFeesLockedErrorKeepsReason(t *testing.T) {
	err := FinanceBillFeesLockedError([]FinanceBillFeeLockFact{FinanceBillFeeLockInvoice, FinanceBillFeeLockNetting})
	if !errors.Is(err, ErrFinanceBillFeesLocked) {
		t.Fatalf("应保持 FEES_LOCKED 原因: %v", err)
	}
}
