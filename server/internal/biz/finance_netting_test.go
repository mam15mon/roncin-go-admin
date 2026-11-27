package biz

import (
	"testing"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

func nettingBillForTest(id uuid.UUID, direction OrderFeeDirection, total, verified, netted string, version uint64) *FinanceNettingBill {
	return &FinanceNettingBill{
		ID: id, BillNo: "B" + id.String()[:8], BillDate: "2026-09-10", Direction: direction, SettlementPartyID: uuid.MustParse("11111111-1111-1111-1111-111111111111"),
		SettlementPartyName: "验收同行", Currency: "CNY", BaseCurrency: "CNY",
		ExchangeRate: decimal.NewFromInt(1), TotalAmount: decimal.RequireFromString(total),
		VerifiedAmount: decimal.RequireFromString(verified), NettedAmount: decimal.RequireFromString(netted),
		Version: version,
	}
}

func TestValidateFinanceNettingActivation(t *testing.T) {
	receivable := nettingBillForTest(uuid.Must(uuid.NewV7()), OrderFeeReceivable, "100", "0", "0", 1)
	payable := nettingBillForTest(uuid.Must(uuid.NewV7()), OrderFeePayable, "80", "0", "0", 1)
	bills := []*FinanceNettingBill{receivable, payable}
	netting := &FinanceNetting{
		SettlementPartyID: receivable.SettlementPartyID, Currency: "CNY",
		Amount: decimal.RequireFromString("80"),
		Allocations: []*FinanceNettingAllocation{
			{BillID: receivable.ID, Direction: OrderFeeReceivable, Amount: decimal.RequireFromString("80")},
			{BillID: payable.ID, Direction: OrderFeePayable, Amount: decimal.RequireFromString("80")},
		},
	}
	if err := ValidateFinanceNettingActivation(netting, bills); err != nil {
		t.Fatalf("合法确认应通过: %v", err)
	}
	insufficient := nettingBillForTest(payable.ID, OrderFeePayable, "80", "30", "0", 1)
	if err := ValidateFinanceNettingActivation(netting, []*FinanceNettingBill{receivable, insufficient}); err != ErrFinanceNettingBalance {
		t.Fatalf("余额不足错误=%v", err)
	}
	wrongDirection := &FinanceNetting{
		SettlementPartyID: receivable.SettlementPartyID, Currency: "CNY",
		Amount: decimal.RequireFromString("80"),
		Allocations: []*FinanceNettingAllocation{
			{BillID: receivable.ID, Direction: OrderFeeReceivable, Amount: decimal.RequireFromString("80")},
			{BillID: payable.ID, Direction: OrderFeeReceivable, Amount: decimal.RequireFromString("80")},
		},
	}
	if err := ValidateFinanceNettingActivation(wrongDirection, bills); err != ErrFinanceNettingInvalid {
		t.Fatalf("分摊方向与账单不一致错误=%v", err)
	}
	unbalanced := &FinanceNetting{
		SettlementPartyID: receivable.SettlementPartyID, Currency: "CNY",
		Amount: decimal.RequireFromString("80"),
		Allocations: []*FinanceNettingAllocation{
			{BillID: receivable.ID, Direction: OrderFeeReceivable, Amount: decimal.RequireFromString("60")},
			{BillID: payable.ID, Direction: OrderFeePayable, Amount: decimal.RequireFromString("80")},
		},
	}
	if err := ValidateFinanceNettingActivation(unbalanced, bills); err != ErrFinanceNettingInvalid {
		t.Fatalf("双向分摊合计不等错误=%v", err)
	}
}

func batchNettingBillForTest(id uuid.UUID, partyID uuid.UUID, direction OrderFeeDirection, total string) *FinanceBill {
	amount := decimal.RequireFromString(total)
	return &FinanceBill{
		ID: id, OrganizationID: uuid.MustParse("22222222-2222-2222-2222-222222222222"),
		BillNo: "B" + id.String()[:8], Direction: direction,
		SettlementPartyID: partyID, SettlementPartyName: "验收同行", Currency: "CNY", BaseCurrency: "CNY",
		ExchangeRate: decimal.NewFromInt(1), TotalAmount: amount, BaseCurrencyAmount: amount, Version: 1,
	}
}

func TestPlanBatchFinanceNettingsGroupsByPartyAndCurrency(t *testing.T) {
	organizationID := uuid.MustParse("22222222-2222-2222-2222-222222222222")
	batchID := uuid.New()
	partyA, partyB := uuid.New(), uuid.New()
	bills := []*FinanceBill{
		batchNettingBillForTest(uuid.Must(uuid.NewV7()), partyA, OrderFeeReceivable, "100"),
		batchNettingBillForTest(uuid.Must(uuid.NewV7()), partyA, OrderFeePayable, "40"),
		batchNettingBillForTest(uuid.Must(uuid.NewV7()), partyA, OrderFeePayable, "30"),
		batchNettingBillForTest(uuid.Must(uuid.NewV7()), partyB, OrderFeeReceivable, "10"),
		batchNettingBillForTest(uuid.Must(uuid.NewV7()), partyB, OrderFeePayable, "90"),
	}
	nettings, err := planBatchFinanceNettings(organizationID, batchID, "batch-key", bills)
	if err != nil {
		t.Fatalf("批次对冲计划失败: %v", err)
	}
	if len(nettings) != 2 {
		t.Fatalf("应按结算单位与币种生成两张对冲单: %#v", nettings)
	}
	byParty := map[uuid.UUID]*FinanceNetting{}
	for _, netting := range nettings {
		byParty[netting.SettlementPartyID] = netting
	}
	if !byParty[partyA].Amount.Equal(decimal.RequireFromString("70")) || !byParty[partyB].Amount.Equal(decimal.RequireFromString("10")) {
		t.Fatalf("对冲金额错误: A=%s B=%s", byParty[partyA].Amount, byParty[partyB].Amount)
	}
	for _, netting := range nettings {
		if netting.BatchID == nil || *netting.BatchID != batchID {
			t.Fatalf("对冲单应关联批次: %#v", netting)
		}
		receivableSum, payableSum := decimal.Zero, decimal.Zero
		for _, allocation := range netting.Allocations {
			if allocation.Direction == OrderFeeReceivable {
				receivableSum = receivableSum.Add(allocation.Amount)
			} else {
				payableSum = payableSum.Add(allocation.Amount)
			}
		}
		if !receivableSum.Equal(netting.Amount) || !payableSum.Equal(netting.Amount) {
			t.Fatalf("双向分摊合计必须等于对冲金额: %#v", netting)
		}
		if netting.IdempotencyKey != financeBillBatchNettingKey("batch-key", netting.SettlementPartyID, netting.Currency) {
			t.Fatalf("幂等键不具确定性: %s", netting.IdempotencyKey)
		}
	}
}

func TestPlanBatchFinanceNettingsRejectsInvalidInputs(t *testing.T) {
	organizationID := uuid.MustParse("22222222-2222-2222-2222-222222222222")
	partyID := uuid.New()
	singleDirection := []*FinanceBill{
		batchNettingBillForTest(uuid.Must(uuid.NewV7()), partyID, OrderFeeReceivable, "100"),
	}
	if _, err := planBatchFinanceNettings(organizationID, uuid.New(), "batch-key", singleDirection); err != ErrFinanceNettingSingleDirection {
		t.Fatalf("单方向批次对冲错误=%v", err)
	}
	baseMismatch := batchNettingBillForTest(uuid.Must(uuid.NewV7()), partyID, OrderFeePayable, "50")
	baseMismatch.BaseCurrency = "USD"
	if _, err := planBatchFinanceNettings(organizationID, uuid.New(), "batch-key", []*FinanceBill{
		batchNettingBillForTest(uuid.Must(uuid.NewV7()), partyID, OrderFeeReceivable, "100"), baseMismatch,
	}); err != ErrFinanceNettingMismatch {
		t.Fatalf("跨本位币批次对冲错误=%v", err)
	}
}

func TestBuildFinanceNettingPairsComputesGrossOffsetAndNet(t *testing.T) {
	partyID := uuid.New()
	groups := []*FinanceBillBatchPreviewGroup{
		{SettlementPartyID: partyID, SettlementPartyName: "验收同行", Currency: "CNY", Direction: OrderFeeReceivable, TotalAmount: decimal.RequireFromString("100")},
		{SettlementPartyID: partyID, SettlementPartyName: "验收同行", Currency: "CNY", Direction: OrderFeePayable, TotalAmount: decimal.RequireFromString("70")},
		{SettlementPartyID: partyID, SettlementPartyName: "验收同行", Currency: "USD", Direction: OrderFeeReceivable, TotalAmount: decimal.RequireFromString("10")},
		{SettlementPartyID: partyID, SettlementPartyName: "验收同行", Currency: "USD", Direction: OrderFeePayable, TotalAmount: decimal.RequireFromString("25")},
	}
	pairs := buildFinanceNettingPairs(groups)
	if len(pairs) != 2 {
		t.Fatalf("应按币种分别成对: %#v", pairs)
	}
	byCurrency := map[string]*FinanceBillBatchNettingPair{}
	for _, pair := range pairs {
		byCurrency[pair.Currency] = pair
	}
	cny, usd := byCurrency["CNY"], byCurrency["USD"]
	if !cny.OffsetAmount.Equal(decimal.RequireFromString("70")) || !cny.NetReceivableAmount.Equal(decimal.RequireFromString("30")) || !cny.NetPayableAmount.IsZero() {
		t.Fatalf("CNY 对汇总错误: %#v", cny)
	}
	if !usd.OffsetAmount.Equal(decimal.RequireFromString("10")) || !usd.NetPayableAmount.Equal(decimal.RequireFromString("15")) || !usd.NetReceivableAmount.IsZero() {
		t.Fatalf("USD 对汇总错误: %#v", usd)
	}
}

// TestPlanBatchFinanceNettingsRecordsBothBaseAmounts 验证批量建账路径同样分侧累加
// 两端本位币并计算汇差。
func TestPlanBatchFinanceNettingsRecordsBothBaseAmounts(t *testing.T) {
	organizationID := uuid.MustParse("22222222-2222-2222-2222-222222222222")
	partyID := uuid.New()
	receivable := batchNettingBillForTest(uuid.Must(uuid.NewV7()), partyID, OrderFeeReceivable, "100")
	receivable.Currency = "USD"
	receivable.ExchangeRate = decimal.RequireFromString("6.5")
	receivable.BaseCurrencyAmount = decimal.RequireFromString("650")
	payable := batchNettingBillForTest(uuid.Must(uuid.NewV7()), partyID, OrderFeePayable, "100")
	payable.Currency = "USD"
	payable.ExchangeRate = decimal.RequireFromString("7.0")
	payable.BaseCurrencyAmount = decimal.RequireFromString("700")
	nettings, err := planBatchFinanceNettings(organizationID, uuid.New(), "batch-key-base", []*FinanceBill{receivable, payable})
	if err != nil {
		t.Fatalf("批次对冲计划失败: %v", err)
	}
	if len(nettings) != 1 {
		t.Fatalf("应生成一张对冲单: %#v", nettings)
	}
	netting := nettings[0]
	if !netting.BaseCurrencyAmount.Equal(decimal.RequireFromString("650")) {
		t.Fatalf("应收侧本位币应为 650: %s", netting.BaseCurrencyAmount)
	}
	if !netting.PayableBaseAmount.Equal(decimal.RequireFromString("700")) {
		t.Fatalf("应付侧本位币应为 700: %s", netting.PayableBaseAmount)
	}
	if !netting.ExchangeGainLoss.Equal(decimal.RequireFromString("50")) {
		t.Fatalf("对冲汇差应为 50: %s", netting.ExchangeGainLoss)
	}
}

func TestPlanBatchFinanceNettingsUsesBillBaseAmountForMixedRateBill(t *testing.T) {
	organizationID := uuid.MustParse("22222222-2222-2222-2222-222222222222")
	partyID := uuid.New()
	// 混合汇率账单：30 USD（10@7.01 + 20@7.12 = 212.50），加权 4 位汇率为 7.0833（乘 30 为 212.499，差 0.001）。
	// 全额对冲必须按 bill.BaseCurrencyAmount 精准消耗 212.50。
	receivable := batchNettingBillForTest(uuid.Must(uuid.NewV7()), partyID, OrderFeeReceivable, "30")
	receivable.Currency = "USD"
	receivable.ExchangeRate = decimal.RequireFromString("7.0833")
	receivable.ExchangeRateSource = ExchangeRateSourceDerived
	receivable.BaseCurrencyAmount = decimal.RequireFromString("212.50")
	payable := batchNettingBillForTest(uuid.Must(uuid.NewV7()), partyID, OrderFeePayable, "30")
	payable.Currency = "USD"
	payable.ExchangeRate = decimal.RequireFromString("7.10")
	payable.BaseCurrencyAmount = decimal.RequireFromString("213.00")

	nettings, err := planBatchFinanceNettings(organizationID, uuid.New(), "batch-key-mixed", []*FinanceBill{receivable, payable})
	if err != nil {
		t.Fatalf("混合汇率全额对冲失败: %v", err)
	}
	if !nettings[0].BaseCurrencyAmount.Equal(decimal.RequireFromString("212.50")) {
		t.Fatalf("混合汇率全额对冲应收本位币应精准等于 212.50，实际 %s", nettings[0].BaseCurrencyAmount)
	}
	if !nettings[0].ExchangeGainLoss.Equal(decimal.RequireFromString("0.50")) {
		t.Fatalf("混合汇率全额对冲汇差应为 0.50，实际 %s", nettings[0].ExchangeGainLoss)
	}
}
