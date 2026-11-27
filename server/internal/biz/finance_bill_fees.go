package biz

import (
	"context"
	"sort"
	"strings"
	"unicode/utf8"

	"github.com/go-kratos/kratos/v3/errors"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	financev1 "github.com/roncin/roncin-go-admin/server/api/finance/v1"
)

var (
	// ErrFinanceBillFeesLocked 表示账单存在有效发票、核销、对冲等财务事实，禁止增删费用。
	ErrFinanceBillFeesLocked = errors.Conflict(reasonFromProto(financev1.ErrorReason_ERROR_REASON_FINANCE_BILL_FEES_LOCKED), "账单已有发票、核销或对冲记录，不能增删费用；请先撤销相关财务记录")
	// ErrFinanceBillLastFee 表示增删后账单不再有有效费用；释放全部费用须删除账单。
	ErrFinanceBillLastFee = errors.Conflict(reasonFromProto(financev1.ErrorReason_ERROR_REASON_FINANCE_BILL_LAST_FEE), "账单至少保留一条费用；如需释放全部费用，请删除账单")
)

var financeBillFeeLockFactLabels = map[FinanceBillFeeLockFact]string{
	FinanceBillFeeLockInvoice:          "发票",
	FinanceBillFeeLockVerification:     "核销",
	FinanceBillFeeLockNetting:          "对冲",
	FinanceBillFeeLockInvoiceExemption: "无需发票标记",
}

// FinanceBillFeesLockedError 返回带事实类型的费用锁定错误；提示文案列出全部事实，元数据 facts 供审计与排查。
func FinanceBillFeesLockedError(facts []FinanceBillFeeLockFact) error {
	codes := make([]string, 0, len(facts))
	labels := make([]string, 0, len(facts))
	for _, fact := range facts {
		codes = append(codes, string(fact))
		if label, exists := financeBillFeeLockFactLabels[fact]; exists {
			labels = append(labels, label)
		}
	}
	message := "账单已有" + strings.Join(labels, "、") + "，不能增删费用；请先撤销相关财务记录"
	return errors.New(int(ErrFinanceBillFeesLocked.Code), ErrFinanceBillFeesLocked.Reason, message).WithMetadata(map[string]string{"facts": strings.Join(codes, ",")})
}

// UpdateFinanceBillFeesInput 是账单费用增删请求；增加与移除可同时出现。
type UpdateFinanceBillFeesInput struct {
	ID              uuid.UUID
	ExpectedVersion uint64
	AddFeeIDs       []uuid.UUID
	RemoveFeeIDs    []uuid.UUID
}

// FinanceBillFeeCandidateFilter 是账单可加入费用候选的分页与关键字过滤条件。
type FinanceBillFeeCandidateFilter struct {
	Page, PageSize int
	Keyword        string
}

// normalizeUpdateFinanceBillFees 校验增删列表：至少一项非空、各不超过分页上限、无空 ID、无重复且增删不交叉；
// 结果按 ID 排序，便于仓储固定加锁顺序。
func normalizeUpdateFinanceBillFees(input UpdateFinanceBillFeesInput) (UpdateFinanceBillFeesInput, error) {
	if input.ID == uuid.Nil || input.ExpectedVersion == 0 || (len(input.AddFeeIDs) == 0 && len(input.RemoveFeeIDs) == 0) || len(input.AddFeeIDs) > MaxListPageSize || len(input.RemoveFeeIDs) > MaxListPageSize {
		return UpdateFinanceBillFeesInput{}, ErrFinanceBillInvalidArgument
	}
	seen := make(map[uuid.UUID]struct{}, len(input.AddFeeIDs)+len(input.RemoveFeeIDs))
	for _, ids := range [][]uuid.UUID{input.AddFeeIDs, input.RemoveFeeIDs} {
		for _, id := range ids {
			if id == uuid.Nil {
				return UpdateFinanceBillFeesInput{}, ErrFinanceBillInvalidArgument
			}
			if _, exists := seen[id]; exists {
				return UpdateFinanceBillFeesInput{}, ErrFinanceBillInvalidArgument
			}
			seen[id] = struct{}{}
		}
	}
	input.AddFeeIDs = sortedFinanceBillFeeIDs(input.AddFeeIDs)
	input.RemoveFeeIDs = sortedFinanceBillFeeIDs(input.RemoveFeeIDs)
	return input, nil
}

func sortedFinanceBillFeeIDs(ids []uuid.UUID) []uuid.UUID {
	result := append([]uuid.UUID{}, ids...)
	sort.Slice(result, func(i, j int) bool { return result[i].String() < result[j].String() })
	return result
}

// ValidateBillFeeForAttach 是费用加入已有账单的逐项校验，账单费用候选与增删提交共用：
// 费用须当前有效且需要建账、未被有效账单占用、属于账单公司，并满足 validateBillFeeScope 的账单口径。
// 不检查待审更正：仓储在费用锁内单独复核。
func ValidateBillFeeForAttach(bill *FinanceBill, item *FinanceBillableFee) error {
	if bill == nil || item == nil || item.Fee == nil || !RequiresAccounting(item.Fee) || item.OrganizationID != bill.OrganizationID {
		return ErrFinanceBillFeeInvalid
	}
	return validateBillFeeScope(bill, item)
}

// validateBillFeeScope 是建账与增删费用共用的账单口径校验：费用未被有效账单占用，且收付方向、结算单位、
// 币种、本币均与账单一致。建账的「需要建账、当前有效、同公司」由仓储锁内复核。
func validateBillFeeScope(bill *FinanceBill, item *FinanceBillableFee) error {
	if bill == nil || item == nil || item.Fee == nil || item.Fee.HasActiveBill {
		return ErrFinanceBillFeeInvalid
	}
	fee := item.Fee
	if SettlementDirection(fee) != bill.Direction || fee.SettlementPartyID != bill.SettlementPartyID || fee.Currency != bill.Currency || fee.BaseCurrency != bill.BaseCurrency {
		return ErrFinanceBillFeeMismatch
	}
	return nil
}

// NewFinanceBillLineFromFee 以费用当前金额、汇率与本位币快照构造有效账单行；
// 账单行直接继承费用按出口 ETD / 进口 ETA 或手工锁汇确定的汇率快照，不按建账日重取。
func NewFinanceBillLineFromFee(billID uuid.UUID, item *FinanceBillableFee) *FinanceBillLine {
	fee := item.Fee
	return &FinanceBillLine{
		ID: uuid.Must(uuid.NewV7()), BillID: billID, OrderFeeID: fee.ID, OrderID: fee.OrderID,
		OrderNo: item.OrderNo, BusinessType: item.BusinessType, FeeCode: fee.FeeCode, FeeName: fee.FeeName,
		Quantity: fee.Quantity, UnitPrice: fee.UnitPrice, TotalAmount: fee.TotalAmount, NetAmount: fee.NetAmount, TaxAmount: fee.TaxAmount, Currency: fee.Currency,
		TaxRate: fee.TaxRate, ExchangeRate: fee.ExchangeRate, ExchangeRateSource: fee.ExchangeRateSource, ExchangeRateDate: fee.ExchangeRateDate, ExchangeRateSettingID: fee.ExchangeRateSettingID,
		BaseCurrency: fee.BaseCurrency, BaseCurrencyAmount: fee.BaseCurrencyAmount, Active: true,
	}
}

// RecomputeFinanceBillAmounts 保留各有效账单行继承自来源费用的汇率与本位币金额快照，
// 汇总账单头金额与本位币合计，并按行汇率一致性推导头汇率摘要：
// 全部活动行汇率相等时沿用一致快照；多汇率合单时头汇率为 4 位加权参考汇率、来源 DERIVED、日期与设置置空。
func RecomputeFinanceBillAmounts(bill *FinanceBill, lines []*FinanceBillLine) error {
	if bill == nil {
		return ErrFinanceBillInvalidArgument
	}
	if len(lines) == 0 {
		return ErrFinanceBillLastFee
	}
	total, net, tax, base := decimal.Zero, decimal.Zero, decimal.Zero, decimal.Zero
	for _, line := range lines {
		if line == nil || line.Currency != bill.Currency || line.BaseCurrency != bill.BaseCurrency {
			return ErrFinanceBillFeeMismatch
		}
		if !line.ExchangeRate.IsPositive() || !line.BaseCurrencyAmount.IsPositive() || !line.TotalAmount.Equal(line.NetAmount.Add(line.TaxAmount)) {
			return ErrFinanceBillBatchMismatch
		}
		total = total.Add(line.TotalAmount)
		net = net.Add(line.NetAmount)
		tax = tax.Add(line.TaxAmount)
		base = base.Add(line.BaseCurrencyAmount)
	}
	total = total.RoundBank(8)
	net = net.RoundBank(8)
	tax = total.Sub(net)
	base = base.RoundBank(8)
	if !total.IsPositive() || !base.IsPositive() {
		return ErrFinanceBillBatchMismatch
	}
	bill.TotalAmount, bill.NetAmount, bill.TaxAmount, bill.BaseCurrencyAmount = total, net, tax, base
	deriveBillHeaderExchangeRate(bill, lines, total, base)
	bill.Lines = lines
	bill.FeeCount = len(lines)
	if bill.EstimatedInvoiceCurrency != nil && bill.EstimatedInvoiceRate != nil {
		currency, rate, amount, err := financeBillEstimatedInvoiceSnapshot(bill.Currency, total, FinanceBillBatchPreviewGroupConfig{EstimatedInvoiceCurrency: bill.EstimatedInvoiceCurrency, EstimatedInvoiceRate: bill.EstimatedInvoiceRate})
		if err != nil {
			return err
		}
		bill.EstimatedInvoiceCurrency, bill.EstimatedInvoiceRate, bill.EstimatedInvoiceAmount = &currency, &rate, &amount
	}
	return validateFinanceBillAmountInvariants(bill)
}

func deriveBillHeaderExchangeRate(bill *FinanceBill, lines []*FinanceBillLine, total, base decimal.Decimal) {
	firstRate := lines[0].ExchangeRate
	allRatesEqual := true
	allSourcesEmpty := true
	for _, line := range lines {
		if !line.ExchangeRate.Equal(firstRate) {
			allRatesEqual = false
		}
		if line.ExchangeRateSource != "" {
			allSourcesEmpty = false
		}
	}
	if !allRatesEqual {
		weighted := base.Div(total).RoundBank(4)
		if !weighted.IsPositive() {
			weighted = base.Div(total).RoundBank(8)
		}
		bill.ExchangeRate = weighted
		bill.ExchangeRateSource = ExchangeRateSourceDerived
		bill.ExchangeRateDate = ""
		bill.ExchangeRateSettingID = nil
		return
	}
	bill.ExchangeRate = firstRate
	if allSourcesEmpty {
		if bill.ExchangeRateSource == "" {
			bill.ExchangeRateSource = ExchangeRateSourceDerived
		}
		return
	}
	firstSource := lines[0].ExchangeRateSource
	firstDate := lines[0].ExchangeRateDate
	firstSetting := lines[0].ExchangeRateSettingID
	sameSource := firstSource != ""
	sameDate := firstDate != ""
	sameSetting := true
	for _, line := range lines[1:] {
		if line.ExchangeRateSource != firstSource {
			sameSource = false
		}
		if line.ExchangeRateDate != firstDate {
			sameDate = false
		}
		if !uuidPointersEqual(line.ExchangeRateSettingID, firstSetting) {
			sameSetting = false
		}
	}
	if sameSource {
		bill.ExchangeRateSource = firstSource
	} else {
		bill.ExchangeRateSource = ExchangeRateSourceDerived
	}
	if sameDate {
		bill.ExchangeRateDate = firstDate
	} else {
		bill.ExchangeRateDate = ""
	}
	if sameSetting {
		bill.ExchangeRateSettingID = firstSetting
	} else {
		bill.ExchangeRateSettingID = nil
	}
}

// ListFeeCandidates 返回可加入账单的费用候选；服务端筛选后再以 ValidateBillFeeForAttach 复核，
// 不满足的候选标记为不可选并给出原因，保证候选与提交同一口径。
func (uc *FinanceBillUsecase) ListFeeCandidates(ctx context.Context, organizationIDs []uuid.UUID, billID uuid.UUID, filter FinanceBillFeeCandidateFilter) (*FinanceBillCreationCandidateResult, error) {
	filter.Keyword = strings.TrimSpace(filter.Keyword)
	if !validFinanceBillOrganizationIDs(organizationIDs) || billID == uuid.Nil || !ValidListPagination(filter.Page, filter.PageSize) || utf8.RuneCountInString(filter.Keyword) > 100 {
		return nil, ErrFinanceBillInvalidArgument
	}
	bill, err := uc.repo.Get(ctx, organizationIDs, billID)
	if err != nil {
		return nil, err
	}
	result, err := uc.repo.ListBillFeeCandidates(ctx, bill, filter)
	if err != nil {
		return nil, err
	}
	for _, item := range result.Items {
		if validationErr := ValidateBillFeeForAttach(bill, item); validationErr != nil {
			item.CanBill = false
			item.BlockedReasons = append(item.BlockedReasons, errors.FromError(validationErr).Message)
		}
	}
	return result, nil
}

// UpdateFees 在同一事务中为账单增加与移除费用。锁序、锁定事实复核与金额重算由仓储在事务内完成，
// 完整响应在事务提交后用普通上下文重读。
func (uc *FinanceBillUsecase) UpdateFees(ctx context.Context, organizationIDs []uuid.UUID, actorID uuid.UUID, input UpdateFinanceBillFeesInput) (*FinanceBill, error) {
	if !validFinanceBillOrganizationIDs(organizationIDs) || actorID == uuid.Nil || uc.transactor == nil {
		return nil, ErrFinanceBillInvalidArgument
	}
	normalized, err := normalizeUpdateFinanceBillFees(input)
	if err != nil {
		return nil, err
	}
	existing, err := uc.repo.Get(ctx, organizationIDs, normalized.ID)
	if err != nil {
		return nil, err
	}
	audit := financeBillAudit(existing.OrganizationID, actorID, normalized.ID, "finance.bill.fees.update")
	audit.Details["added_fee_ids"] = joinFinanceBillFeeIDs(normalized.AddFeeIDs)
	audit.Details["removed_fee_ids"] = joinFinanceBillFeeIDs(normalized.RemoveFeeIDs)
	err = uc.transactor.WithinTransaction(ctx, func(txCtx context.Context) error {
		return uc.repo.UpdateFees(txCtx, organizationIDs, normalized, audit)
	})
	if err != nil {
		return nil, err
	}
	return uc.repo.Get(ctx, organizationIDs, normalized.ID)
}

func joinFinanceBillFeeIDs(ids []uuid.UUID) string {
	values := make([]string, 0, len(ids))
	for _, id := range ids {
		values = append(values, id.String())
	}
	return strings.Join(values, ",")
}
