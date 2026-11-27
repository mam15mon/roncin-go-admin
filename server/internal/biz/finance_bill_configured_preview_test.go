package biz

import (
	"context"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

type configuredFinanceBillRepoStub struct {
	FinanceBillRepo
	fees []*FinanceBillableFee
}

func (s *configuredFinanceBillRepoStub) LoadBillableFees(context.Context, uuid.UUID, []uuid.UUID) ([]*FinanceBillableFee, error) {
	return s.fees, nil
}
func (*configuredFinanceBillRepoStub) ValidateBillCurrencies(context.Context, []string) error {
	return nil
}
func (*configuredFinanceBillRepoStub) HydrateBillSettlementAccounts(_ context.Context, bills []*FinanceBill) error {
	for _, bill := range bills {
		bill.SettlementAccountName, bill.SettlementAccountHolder = "结算账户", "验收客户"
		bill.SettlementBankName, bill.SettlementBankAccount, bill.SettlementAccountCurrency = "验收银行", "001", bill.Currency
	}
	return nil
}

func (*configuredFinanceBillRepoStub) GetPartnerCreditSummaries(context.Context, uuid.UUID, []uuid.UUID) (map[uuid.UUID]*PartnerCreditSummary, error) {
	return map[uuid.UUID]*PartnerCreditSummary{}, nil
}

func TestConfiguredFinanceBillPreviewSplitsByFeeCurrencyAndUsesBillBaseRate(t *testing.T) {
	organizationID, partyID, accountID := uuid.New(), uuid.New(), uuid.New()
	cnyFee := financeBillableFeeForTest(partyID, "100", "94", "6", "100")
	usdFee := financeBillableFeeForTest(partyID, "10", "8", "2", "72")
	usdFee.Fee.Currency, usdFee.Fee.ExchangeRate, usdFee.Fee.ExchangeRateSource, usdFee.Fee.ExchangeRateDate, usdFee.Fee.BaseCurrencyAmount = "USD", decimal.RequireFromString("7.2"), ExchangeRateSourceWeekly, "2026-09-05", decimal.RequireFromString("72")
	cnyFee.Fee.ExchangeRateSource, cnyFee.Fee.ExchangeRateDate = ExchangeRateSourceSystem, "2026-09-05"
	fees := []*FinanceBillableFee{usdFee, cnyFee}
	rates := NewExchangeRateUsecase(&exchangeRateRepoStub{rateContext: &ExchangeRateContext{OwnerOrganizationID: organizationID, BaseCurrency: "CNY"}}, nil)
	uc := NewFinanceBillUsecase(&configuredFinanceBillRepoStub{fees: fees}, rates, nil, nil)
	input := PreviewFinanceBillBatchInput{FeeIDs: []uuid.UUID{cnyFee.Fee.ID, usdFee.Fee.ID}, GroupingPolicy: FinanceBillGroupingPolicy{Mode: "NORMAL"}}
	initial, err := uc.PreviewBatch(t.Context(), organizationID, input)
	if err != nil || len(initial.Groups) != 2 || initial.Groups[0].GroupToken != "" || initial.Groups[1].GroupToken != "" {
		t.Fatalf("初次预览应按费用币种分叶且未签发令牌: %#v, %v", initial, err)
	}
	for _, group := range initial.Groups {
		input.GroupConfigs = append(input.GroupConfigs, FinanceBillBatchPreviewGroupConfig{GroupKey: group.GroupKey, BillDate: "2026-09-10", SettlementAccountID: accountID})
	}
	preview, err := uc.PreviewBatch(t.Context(), organizationID, input)
	if err != nil {
		t.Fatalf("完整预览失败: %#v, %v", preview, err)
	}
	tokens := map[string]string{}
	for _, group := range preview.Groups {
		if len(group.GroupToken) != 64 {
			t.Fatalf("完整配置的组必须签发组令牌: %#v", group)
		}
		tokens[group.Currency] = group.GroupToken
		if !group.ConfigurationComplete || group.preparedBill == nil || group.Currency != group.Fees[0].Fee.Currency || group.preparedBill.ExchangeRateDate != group.Fees[0].Fee.ExchangeRateDate {
			t.Fatalf("费用币种或费用汇率日期未固化: %#v", group)
		}
		if err := validateFinanceBillAmountInvariants(group.preparedBill); err != nil {
			t.Fatal(err)
		}
	}
	// 只改 USD 费用版本：仅 USD 组令牌轮转，CNY 组令牌保持不变（组内陈旧只影响该组）。
	fees[0].Fee.Version++
	changed, err := uc.PreviewBatch(t.Context(), organizationID, input)
	if err != nil {
		t.Fatal(err)
	}
	for _, group := range changed.Groups {
		if group.Currency == "USD" && group.GroupToken == tokens["USD"] {
			t.Fatalf("费用版本变化后该组令牌必须轮转: %#v", group)
		}
		if group.Currency == "CNY" && group.GroupToken != tokens["CNY"] {
			t.Fatalf("其他组令牌不应受影响: %#v", group)
		}
	}
}

func TestConfiguredFinanceBillPreviewSplitsMixedDirectionIntoGroups(t *testing.T) {
	organizationID, partyID := uuid.New(), uuid.New()
	receivable, payable := financeBillableFeeForTest(partyID, "100", "100", "0", "100"), financeBillableFeeForTest(partyID, "20", "20", "0", "20")
	payable.Fee.Direction = OrderFeePayable
	preview, err := BuildConfiguredFinanceBillBatchPreview(organizationID, []*FinanceBillableFee{receivable, payable}, PreviewFinanceBillBatchInput{GroupingPolicy: FinanceBillGroupingPolicy{Mode: "NORMAL"}})
	if err != nil || len(preview.Groups) != 2 {
		t.Fatalf("普通模式应收应付应并存并分为两组: %#v, %v", preview, err)
	}
	directions := map[OrderFeeDirection]int{}
	for _, group := range preview.Groups {
		for _, fee := range group.Fees {
			if fee.Fee.Direction != group.Direction {
				t.Fatalf("每组只能有单一方向: %#v", group)
			}
		}
		directions[group.Direction]++
	}
	if directions[OrderFeeReceivable] != 1 || directions[OrderFeePayable] != 1 {
		t.Fatalf("应收、应付应各成一组: %#v", directions)
	}
}

func TestConfiguredFinanceBillInitialPreviewInheritsFeeRateWithoutWeeklyRate(t *testing.T) {
	organizationID, partyID := uuid.New(), uuid.New()
	fee := financeBillableFeeForTest(partyID, "100", "94", "6", "720")
	fee.Fee.Currency = "USD"
	fee.Fee.ExchangeRate = decimal.RequireFromString("7.2")
	fee.Fee.ExchangeRateSource = ExchangeRateSourceWeekly
	fee.Fee.ExchangeRateDate = "2026-09-05"
	fee2 := financeBillableFeeForTest(partyID, "100", "94", "6", "730")
	fee2.Fee.Currency = "USD"
	fee2.Fee.ExchangeRate = decimal.RequireFromString("7.3")
	fee2.Fee.ExchangeRateSource = ExchangeRateSourceManual
	fee2.Fee.ExchangeRateDate = "2026-09-12"
	rateRepo := &exchangeRateRepoStub{
		rateContext: &ExchangeRateContext{OwnerOrganizationID: organizationID, BaseCurrency: "CNY"},
		resolveErr:  ErrExchangeRateMissing,
	}
	uc := NewFinanceBillUsecase(&configuredFinanceBillRepoStub{fees: []*FinanceBillableFee{fee, fee2}}, NewExchangeRateUsecase(rateRepo, nil), nil, nil)
	input := PreviewFinanceBillBatchInput{FeeIDs: []uuid.UUID{fee.Fee.ID, fee2.Fee.ID}, GroupingPolicy: FinanceBillGroupingPolicy{Mode: "NORMAL"}}
	preview, err := uc.PreviewBatch(t.Context(), organizationID, input)
	if err != nil {
		t.Fatalf("当周缺汇率时建账预览应沿用费用汇率成功，错误=%v", err)
	}
	if len(rateRepo.resolveDates) != 0 {
		t.Fatalf("预览不应按建账日查询周汇率: %v", rateRepo.resolveDates)
	}
	if len(preview.Groups) != 1 || !preview.Groups[0].BaseCurrencyAmount.Equal(decimal.NewFromInt(1450)) {
		t.Fatalf("多汇率预览本位币合计错误: %#v", preview.Groups)
	}
}

func TestConfiguredFinanceBillPreviewRejectsUnsupportedGroupingMode(t *testing.T) {
	organizationID, partyID := uuid.New(), uuid.New()
	fee := financeBillableFeeForTest(partyID, "100", "100", "0", "100")
	if _, err := BuildConfiguredFinanceBillBatchPreview(organizationID, []*FinanceBillableFee{fee}, PreviewFinanceBillBatchInput{GroupingPolicy: FinanceBillGroupingPolicy{}}); err != ErrFinanceBillGroupingModeUnsupported {
		t.Fatalf("未指定模式必须 fail-closed，错误=%v", err)
	}
}

func TestConfiguredFinanceBillNettingPreviewSplitsDirectionsIntoLeaves(t *testing.T) {
	organizationID, partyID := uuid.New(), uuid.New()
	receivable := financeBillableFeeForTest(partyID, "100", "100", "0", "100")
	payable := financeBillableFeeForTest(partyID, "20", "20", "0", "20")
	payable.Fee.Direction = OrderFeePayable
	preview, err := BuildConfiguredFinanceBillBatchPreview(organizationID, []*FinanceBillableFee{receivable, payable}, PreviewFinanceBillBatchInput{GroupingPolicy: FinanceBillGroupingPolicy{Mode: "NETTING"}})
	if err != nil {
		t.Fatalf("对冲模式应允许混合方向并按方向分叶: %v", err)
	}
	if len(preview.Groups) != 2 {
		t.Fatalf("应收与应付费用必须分别形成叶子: %#v", preview.Groups)
	}
	directions := map[OrderFeeDirection]bool{}
	for _, group := range preview.Groups {
		directions[group.Direction] = true
	}
	if !directions[OrderFeeReceivable] || !directions[OrderFeePayable] {
		t.Fatalf("对冲叶子应同时包含应收与应付: %#v", preview.Groups)
	}
}

func TestConfiguredFinanceBillNettingPreviewRejectsSingleDirection(t *testing.T) {
	organizationID, partyID := uuid.New(), uuid.New()
	receivable := financeBillableFeeForTest(partyID, "100", "100", "0", "100")
	payableOtherParty := financeBillableFeeForTest(uuid.New(), "20", "20", "0", "20")
	payableOtherParty.Fee.Direction = OrderFeePayable
	if _, err := BuildConfiguredFinanceBillBatchPreview(organizationID, []*FinanceBillableFee{receivable, payableOtherParty}, PreviewFinanceBillBatchInput{GroupingPolicy: FinanceBillGroupingPolicy{Mode: "NETTING"}}); err != ErrFinanceNettingSingleDirection {
		t.Fatalf("对冲模式下同一结算单位缺少反方向费用必须拒绝，错误=%v", err)
	}
}

func TestConfiguredFinanceBillPreviewRejectsEmptyFeesAsInvalidArgument(t *testing.T) {
	if _, err := BuildConfiguredFinanceBillBatchPreview(
		uuid.New(),
		nil,
		PreviewFinanceBillBatchInput{GroupingPolicy: FinanceBillGroupingPolicy{Mode: "NORMAL"}},
	); err != ErrFinanceBillInvalidArgument {
		t.Fatalf("空费用错误=%v，期望参数错误", err)
	}
}

func TestConfiguredFinanceBillPreviewRejectsIncompleteOrSameCurrencyEstimatedRate(t *testing.T) {
	organizationID, partyID, accountID := uuid.New(), uuid.New(), uuid.New()
	fee := financeBillableFeeForTest(partyID, "100", "94", "6", "100")
	rate := decimal.RequireFromString("1.2")
	if _, err := BuildConfiguredFinanceBillBatchPreview(organizationID, []*FinanceBillableFee{fee}, PreviewFinanceBillBatchInput{
		GroupingPolicy: FinanceBillGroupingPolicy{Mode: "NORMAL"},
		GroupConfigs:   []FinanceBillBatchPreviewGroupConfig{{GroupKey: "group", EstimatedInvoiceRate: &rate}},
	}); err != ErrFinanceBillInvalidArgument {
		t.Fatalf("预计开票汇率缺币种时错误=%v", err)
	}

	rates := NewExchangeRateUsecase(&exchangeRateRepoStub{rateContext: &ExchangeRateContext{OwnerOrganizationID: organizationID, BaseCurrency: "CNY"}}, nil)
	uc := NewFinanceBillUsecase(&configuredFinanceBillRepoStub{fees: []*FinanceBillableFee{fee}}, rates, nil, nil)
	initial, err := uc.PreviewBatch(t.Context(), organizationID, PreviewFinanceBillBatchInput{FeeIDs: []uuid.UUID{fee.Fee.ID}, GroupingPolicy: FinanceBillGroupingPolicy{Mode: "NORMAL"}})
	if err != nil || len(initial.Groups) != 1 {
		t.Fatalf("初次预览失败: %#v, %v", initial, err)
	}
	currency := "CNY"
	_, err = uc.PreviewBatch(t.Context(), organizationID, PreviewFinanceBillBatchInput{
		FeeIDs: []uuid.UUID{fee.Fee.ID}, GroupingPolicy: FinanceBillGroupingPolicy{Mode: "NORMAL"},
		GroupConfigs: []FinanceBillBatchPreviewGroupConfig{{GroupKey: initial.Groups[0].GroupKey, BillDate: "2026-09-10", SettlementAccountID: accountID, EstimatedInvoiceCurrency: &currency, EstimatedInvoiceRate: &rate}},
	})
	if err != ErrFinanceBillInvalidArgument {
		t.Fatalf("同币种预计开票非 1 汇率错误=%v", err)
	}
}

func TestNormalizeFinanceBillBatchGroupsRejectsEstimatedRateWithoutCurrency(t *testing.T) {
	rate := decimal.RequireFromString("1.2")
	if _, err := normalizeFinanceBillBatchGroups([]CreateFinanceBillBatchGroupInput{{
		GroupKey:             strings.Repeat("a", 64),
		GroupToken:           strings.Repeat("b", 64),
		FeeIDs:               []uuid.UUID{uuid.New()},
		StatementTitle:       "测试结算单位",
		BillDate:             "2026-09-10",
		SettlementAccountID:  uuid.New(),
		EstimatedInvoiceRate: &rate,
	}}); err != ErrFinanceBillInvalidArgument {
		t.Fatalf("批量创建预计开票汇率缺币种错误=%v", err)
	}
}
