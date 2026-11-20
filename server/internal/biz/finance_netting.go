package biz

import (
	"context"
	"log/slog"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-kratos/kratos/v3/errors"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

var (
	ErrFinanceNettingDeleteBlocked   = errors.Conflict("FINANCE_NETTING_DELETE_BLOCKED", "存在更晚的结算，请先删除")
	ErrFinanceNettingNotFound        = errors.NotFound("FINANCE_NETTING_NOT_FOUND", "对冲单不存在")
	ErrFinanceNettingInvalid         = errors.BadRequest("FINANCE_NETTING_INVALID", "对冲参数不合法")
	ErrFinanceNettingMismatch        = errors.BadRequest("FINANCE_NETTING_MISMATCH", "对冲账单必须属于同一组织、同一结算单位并具有相同账单币种，或不在当前权限范围内")
	ErrFinanceNettingBalance         = errors.Conflict("FINANCE_NETTING_BALANCE", "账单可用余额不足以完成本次对冲")
	ErrFinanceNettingTransition      = errors.Conflict("FINANCE_NETTING_TRANSITION", "当前对冲状态不允许执行该操作")
	ErrFinanceNettingVersionConflict = errors.Conflict("FINANCE_NETTING_VERSION_CONFLICT", "对冲单已被其他操作人修改，请刷新后重试")
	ErrFinanceNettingIdempotency     = errors.Conflict("FINANCE_NETTING_IDEMPOTENCY", "对冲请求幂等键已被其他请求使用")
	ErrFinanceNettingSingleDirection = errors.BadRequest("FINANCE_NETTING_SINGLE_DIRECTION", "对冲建账需在同一结算单位、同一账单币种下同时包含应收和应付费用，单方向费用请使用普通账单")
)

// FinanceNettingAllocation 是在原始账单上形成的抵销分摊。
type FinanceNettingAllocation struct {
	SourceFeeID        *uuid.UUID
	ID                 uuid.UUID
	NettingID          uuid.UUID
	BillID             uuid.UUID
	BillNo             string
	Direction          OrderFeeDirection
	Amount             decimal.Decimal
	BaseCurrencyAmount decimal.Decimal
}

// FinanceNetting 只保存双方共同账单币种的抵销金额，不保存对冲汇率，也不产生混合币种总额。
// BaseCurrencyAmount 语义固化为应收侧抵销本位币；PayableBaseAmount 为应付侧抵销本位币，
// ExchangeGainLoss 为应付侧减应收侧的对冲汇差（同币种同汇率时为 0，可为负）。
type FinanceNetting struct {
	CorrectionRequestID *uuid.UUID
	ID                  uuid.UUID
	OrganizationID      uuid.UUID
	OrganizationName    string
	BatchID             *uuid.UUID
	BatchNo             string
	NettingNo           string
	IdempotencyKey      string
	RequestHash         string

	SettlementPartyID   uuid.UUID
	SettlementPartyName string
	Currency            string
	Amount              decimal.Decimal
	BaseCurrency        string
	BaseCurrencyAmount  decimal.Decimal
	PayableBaseAmount   decimal.Decimal
	ExchangeGainLoss    decimal.Decimal
	Note                *string
	Version             uint64

	EffectiveAt          time.Time
	CanDelete            bool
	DeleteBlockedReason  string
	Allocations          []*FinanceNettingAllocation
	CreatedAt, UpdatedAt time.Time
}

// FinanceNettingBill 是锁内读取的账单余额事实；可用余额 = 总额 - 有效核销 - 有效对冲。
type FinanceNettingBill struct {
	EligibleAmount      *decimal.Decimal
	SourceFeeID         *uuid.UUID
	CorrectionRequestID *uuid.UUID
	ID                  uuid.UUID
	BillNo              string
	BillDate            string
	Direction           OrderFeeDirection
	SettlementPartyID   uuid.UUID
	SettlementPartyName string
	Currency            string
	BaseCurrency        string
	ExchangeRate        decimal.Decimal
	TotalAmount         decimal.Decimal
	VerifiedAmount      decimal.Decimal
	NettedAmount        decimal.Decimal
	Version             uint64
}

func (b *FinanceNettingBill) AvailableAmount() decimal.Decimal {
	if b.EligibleAmount != nil {
		return *b.EligibleAmount
	}
	available := b.TotalAmount.Sub(b.VerifiedAmount).Sub(b.NettedAmount)
	if available.IsNegative() {
		return decimal.Zero
	}
	return available.Round(8)
}

type FinanceNettingFilter struct {
	Page, PageSize int
	Keyword        string

	SettlementPartyID *uuid.UUID
	Currency          string
}

type FinanceNettingListResult struct {
	MatchedSummary FinanceLedgerMatchedSummary
	Items          []*FinanceNetting
	Total          int64
	Summary        FinanceNettingSummary
}

type FinanceNettingSummary struct {
	AmountsByBaseCurrency []FinanceNettingBaseCurrencyAmount
}

type FinanceNettingBaseCurrencyAmount struct {
	BaseCurrency      string
	NettingBaseAmount decimal.Decimal
}

type FinanceNettingRepo interface {
	List(ctx context.Context, organizationIDs []uuid.UUID, filter FinanceNettingFilter) (*FinanceNettingListResult, error)
	// LockNettingBills 在共享事务内按账单主键稳定排序加锁并计算核销与对冲余额。
	LockNettingBills(ctx context.Context, organizationID uuid.UUID, billIDs []uuid.UUID) ([]*FinanceNettingBill, error)
	// LockNetting 在共享事务内锁定对冲单本体（含分摊）。
	LockNetting(ctx context.Context, organizationIDs []uuid.UUID, id uuid.UUID) (*FinanceNetting, error)
	Delete(ctx context.Context, organizationIDs []uuid.UUID, actorID, id uuid.UUID, expectedVersion uint64) error
}

type FinanceNettingUsecase struct {
	repo       FinanceNettingRepo
	transactor Transactor
	logger     *slog.Logger
}

func NewFinanceNettingUsecase(repo FinanceNettingRepo, transactor Transactor, logger *slog.Logger) *FinanceNettingUsecase {
	return &FinanceNettingUsecase{repo: repo, transactor: transactor, logger: logger}
}

func (uc *FinanceNettingUsecase) List(ctx context.Context, organizationIDs []uuid.UUID, filter FinanceNettingFilter) (*FinanceNettingListResult, error) {
	filter.Keyword = strings.TrimSpace(filter.Keyword)
	filter.Currency = strings.ToUpper(strings.TrimSpace(filter.Currency))
	if !validFinanceBillOrganizationIDs(organizationIDs) || !ValidListPagination(filter.Page, filter.PageSize) || utf8.RuneCountInString(filter.Keyword) > 100 {
		return nil, ErrFinanceNettingInvalid
	}
	if filter.Currency != "" && !financeBillCurrencyPattern.MatchString(filter.Currency) {
		return nil, ErrFinanceNettingInvalid
	}
	return uc.repo.List(ctx, organizationIDs, filter)
}

// ValidateFinanceNettingActivation 在确认事务内复核每条分摊：账单有效、同单位同币种且可用余额充足。
func ValidateFinanceNettingActivation(netting *FinanceNetting, bills []*FinanceNettingBill) error {
	if netting == nil || len(netting.Allocations) == 0 || len(bills) == 0 {
		return ErrFinanceNettingInvalid
	}
	billByID := make(map[uuid.UUID]*FinanceNettingBill, len(bills))
	for _, bill := range bills {
		if bill == nil {
			return ErrFinanceNettingInvalid
		}
		billByID[bill.ID] = bill
	}
	receivableSum, payableSum := decimal.Zero, decimal.Zero
	for _, allocation := range netting.Allocations {
		bill := billByID[allocation.BillID]
		if bill == nil || bill.SettlementPartyID != netting.SettlementPartyID || bill.Currency != netting.Currency {
			return ErrFinanceNettingTransition
		}
		if (netting.CorrectionRequestID == nil) != (bill.CorrectionRequestID == nil) || (netting.CorrectionRequestID != nil && *netting.CorrectionRequestID != *bill.CorrectionRequestID) {
			return ErrFinanceNettingTransition
		}
		if allocation.Direction != bill.Direction {
			return ErrFinanceNettingInvalid
		}
		if (allocation.SourceFeeID == nil) != (bill.SourceFeeID == nil) || (allocation.SourceFeeID != nil && *allocation.SourceFeeID != *bill.SourceFeeID) {
			return ErrFinanceNettingTransition
		}
		if bill.AvailableAmount().LessThan(allocation.Amount) {
			return ErrFinanceNettingBalance
		}
		if allocation.Direction == OrderFeeReceivable {
			receivableSum = receivableSum.Add(allocation.Amount)
		} else {
			payableSum = payableSum.Add(allocation.Amount)
		}
	}
	if !receivableSum.Equal(netting.Amount) || !payableSum.Equal(netting.Amount) {
		return ErrFinanceNettingInvalid
	}
	return nil
}

func (uc *FinanceNettingUsecase) Delete(ctx context.Context, organizationIDs []uuid.UUID, actorID, id uuid.UUID, expectedVersion uint64) error {
	if !validFinanceBillOrganizationIDs(organizationIDs) || actorID == uuid.Nil || id == uuid.Nil || expectedVersion == 0 {
		return ErrFinanceNettingInvalid
	}
	return uc.repo.Delete(ctx, organizationIDs, actorID, id, expectedVersion)
}

// planBatchFinanceNettings 为对冲建账批次按“结算单位 + 账单币种”生成对冲结算单。
// 输入是同事务内新建的原始账单（未核销、未对冲），可用余额即账单总额；
// 抵销额为双方总额较小值，分摊按账单主键稳定顺序贪心填充，与独立创建口径一致。
func planBatchFinanceNettings(organizationID, batchID uuid.UUID, batchKey string, bills []*FinanceBill) ([]*FinanceNetting, error) {
	if organizationID == uuid.Nil || batchID == uuid.Nil || batchKey == "" || len(bills) == 0 {
		return nil, ErrFinanceNettingInvalid
	}
	type pairBills struct {
		settlementPartyID   uuid.UUID
		settlementPartyName string
		currency, base      string
		correctionRequestID *uuid.UUID
		receivable, payable []*FinanceBill
	}
	pairs := make(map[string]*pairBills)
	keys := make([]string, 0)
	for _, bill := range bills {
		if bill == nil || bill.OrganizationID != organizationID || (bill.Direction != OrderFeeReceivable && bill.Direction != OrderFeePayable) ||
			!financeBillCurrencyPattern.MatchString(bill.Currency) || !bill.TotalAmount.IsPositive() || !bill.ExchangeRate.IsPositive() {
			return nil, ErrFinanceNettingInvalid
		}
		key := bill.SettlementPartyID.String() + "|" + bill.Currency
		if bill.CorrectionRequestID != nil {
			key += "|" + bill.CorrectionRequestID.String()
		}
		pair := pairs[key]
		if pair == nil {
			pair = &pairBills{settlementPartyID: bill.SettlementPartyID, settlementPartyName: bill.SettlementPartyName, currency: bill.Currency, base: bill.BaseCurrency, correctionRequestID: bill.CorrectionRequestID}
			pairs[key] = pair
			keys = append(keys, key)
		}
		if bill.BaseCurrency != pair.base {
			return nil, ErrFinanceNettingMismatch
		}
		if bill.Direction == OrderFeeReceivable {
			pair.receivable = append(pair.receivable, bill)
		} else {
			pair.payable = append(pair.payable, bill)
		}
	}
	sort.Strings(keys)
	result := make([]*FinanceNetting, 0, len(keys))
	for _, key := range keys {
		pair := pairs[key]
		if len(pair.receivable) == 0 || len(pair.payable) == 0 {
			return nil, ErrFinanceNettingSingleDirection
		}
		netting := &FinanceNetting{
			CorrectionRequestID: pair.correctionRequestID, ID: uuid.Must(uuid.NewV7()), OrganizationID: organizationID, BatchID: &batchID,
			IdempotencyKey:    financeBillBatchNettingKey(batchKey, pair.settlementPartyID, pair.currency),
			SettlementPartyID: pair.settlementPartyID, SettlementPartyName: pair.settlementPartyName,
			Currency: pair.currency, BaseCurrency: pair.base, Version: 1,
			Allocations: make([]*FinanceNettingAllocation, 0, len(pair.receivable)+len(pair.payable)),
		}
		receivableTotal, payableTotal := decimal.Zero, decimal.Zero
		for _, bill := range pair.receivable {
			receivableTotal = receivableTotal.Add(bill.TotalAmount)
		}
		for _, bill := range pair.payable {
			payableTotal = payableTotal.Add(bill.TotalAmount)
		}
		netting.Amount = decimal.Min(receivableTotal, payableTotal).Round(8)
		if !netting.Amount.IsPositive() {
			return nil, ErrFinanceNettingBalance
		}
		for _, direction := range []OrderFeeDirection{OrderFeeReceivable, OrderFeePayable} {
			var directionBills []*FinanceBill
			if direction == OrderFeeReceivable {
				directionBills = pair.receivable
			} else {
				directionBills = pair.payable
			}
			sorted := append([]*FinanceBill(nil), directionBills...)
			sort.Slice(sorted, func(i, j int) bool {
				if sorted[i].BatchGroupKey != sorted[j].BatchGroupKey {
					return sorted[i].BatchGroupKey < sorted[j].BatchGroupKey
				}
				return sorted[i].ID.String() < sorted[j].ID.String()
			})
			remaining := netting.Amount
			for _, bill := range sorted {
				if !remaining.IsPositive() {
					break
				}
				allocated := decimal.Min(remaining, bill.TotalAmount)
				if !allocated.IsPositive() {
					continue
				}
				baseAmount := allocated.Mul(bill.ExchangeRate).RoundBank(8)
				var sourceFeeID *uuid.UUID
				if bill.CorrectionRequestID != nil {
					if len(bill.Lines) != 1 {
						return nil, ErrFinanceNettingMismatch
					}
					id := bill.Lines[0].OrderFeeID
					sourceFeeID = &id
				}
				netting.Allocations = append(netting.Allocations, &FinanceNettingAllocation{
					SourceFeeID: sourceFeeID,
					ID:          uuid.Must(uuid.NewV7()), NettingID: netting.ID, BillID: bill.ID, BillNo: bill.BillNo,
					Direction: direction, Amount: allocated, BaseCurrencyAmount: baseAmount,
				})
				if direction == OrderFeeReceivable {
					netting.BaseCurrencyAmount = netting.BaseCurrencyAmount.Add(baseAmount)
				} else {
					netting.PayableBaseAmount = netting.PayableBaseAmount.Add(baseAmount)
				}
				remaining = remaining.Sub(allocated)
			}
			if remaining.IsPositive() {
				return nil, ErrFinanceNettingBalance
			}
		}
		netting.BaseCurrencyAmount = netting.BaseCurrencyAmount.RoundBank(8)
		netting.PayableBaseAmount = netting.PayableBaseAmount.RoundBank(8)
		netting.ExchangeGainLoss = netting.PayableBaseAmount.Sub(netting.BaseCurrencyAmount)
		result = append(result, netting)
	}
	return result, nil
}

func financeNettingAudit(organizationID, actorID, nettingID uuid.UUID, action string) *AuditEvent {
	return &AuditEvent{OrganizationID: &organizationID, UserID: &actorID, Action: action, Result: "success", ResourceType: "finance_netting", ResourceID: nettingID.String(), Details: map[string]string{"finance_netting.id": nettingID.String()}}
}
