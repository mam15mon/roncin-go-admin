package biz

import (
	"context"
	"github.com/go-kratos/kratos/v3/errors"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
	"log/slog"
	"sort"
	"strings"
	"time"
	"unicode/utf8"
)

var (
	ErrVerificationNotFound        = errors.NotFound("FINANCE_VERIFICATION_NOT_FOUND", "核销记录不存在")
	ErrVerificationInvalid         = errors.BadRequest("FINANCE_VERIFICATION_INVALID", "核销参数不合法")
	ErrVerificationBalance         = errors.Conflict("FINANCE_VERIFICATION_BALANCE", "核销金额超过资金或账单未核销余额")
	ErrVerificationMismatch        = errors.BadRequest("FINANCE_VERIFICATION_MISMATCH", "核销双方方向、结算单位或币种不一致")
	ErrVerificationVersionConflict = errors.Conflict("FINANCE_VERIFICATION_VERSION_CONFLICT", "核销单已被更新，请刷新后重试")
	ErrVerificationDeleteBlocked   = errors.Conflict("FINANCE_VERIFICATION_DELETE_BLOCKED", "存在更晚的结算，请先删除")
	ErrVerificationIdempotency     = errors.Conflict("FINANCE_VERIFICATION_IDEMPOTENCY", "幂等键已用于不同的核销请求")
	ErrVerificationInvoiceRequired = errors.Conflict("FINANCE_VERIFICATION_INVOICE_REQUIRED", "账单尚未开票，请先登记发票后核销")
)

type VerificationAllocation struct {
	ID, VerificationID, CashflowID, BillID uuid.UUID
	CashflowNo, BillNo                     string
	Amount                                 decimal.Decimal
	BillBaseAmount, CashflowBaseAmount     decimal.Decimal
	ExchangeGainLoss                       decimal.Decimal
}
type FinanceVerification struct {
	ID, OrganizationID, SettlementPartyID uuid.UUID
	VerificationNo, IdempotencyKey        string
	OrganizationName                      string
	CanDelete                             bool
	DeleteBlockedReason                   string
	Direction                             OrderFeeDirection
	SettlementPartyName, Currency         string
	Amount                                decimal.Decimal
	BaseCurrency                          string
	BaseAmount, BillBaseAmount            decimal.Decimal
	CashflowBaseAmount, ExchangeGainLoss  decimal.Decimal
	VerificationDate                      string
	Note                                  *string
	Version                               uint64
	Allocations                           []*VerificationAllocation
	CreatedAt, UpdatedAt                  time.Time
}
type CreateVerificationInput struct {
	Allocations      []*VerificationAllocation
	VerificationDate string
	Note             *string
	IdempotencyKey   string
}
type VerificationFilter struct {
	Page, PageSize    int
	Keyword           string
	Direction         OrderFeeDirection
	SettlementPartyID *uuid.UUID
	BillID            *uuid.UUID
}
type VerificationListResult struct {
	MatchedSummary FinanceLedgerMatchedSummary
	Items          []*FinanceVerification
	Total          int64
	Summary        VerificationSummary
}

// VerificationCreationCandidateFilter 是核销创建工作台的单组织候选约束。
// 最终创建仍在事务内重读并锁定资金流水与账单，不以候选结果作为写入依据。
type VerificationCreationCandidateFilter struct {
	Page, PageSize    int
	Keyword           string
	Direction         OrderFeeDirection
	SettlementPartyID uuid.UUID
	Currency          string
}
type VerificationSummary struct {
	AmountsByBaseCurrency []FinanceBaseCurrencyAmount
}
type VerificationRepo interface {
	List(context.Context, uuid.UUID, VerificationFilter) (*VerificationListResult, error)
	ListScoped(context.Context, []uuid.UUID, VerificationFilter) (*VerificationListResult, error)
	Get(context.Context, uuid.UUID, uuid.UUID) (*FinanceVerification, error)
	GetScoped(context.Context, []uuid.UUID, uuid.UUID) (*FinanceVerification, error)
	GetByKey(context.Context, uuid.UUID, string) (*FinanceVerification, error)
	LoadCashflowContext(context.Context, uuid.UUID, uuid.UUID) (*FinanceCashflow, error)
	LoadCashflowContextScoped(context.Context, []uuid.UUID, uuid.UUID) (*FinanceCashflow, error)
	LockBillOrders(context.Context, uuid.UUID, []uuid.UUID) error
	LockCashflows(context.Context, uuid.UUID, []uuid.UUID) error
	LockNumberRules(context.Context, uuid.UUID, ...DocumentType) error
	ListCashflowCandidates(context.Context, uuid.UUID, VerificationCreationCandidateFilter) (*FinanceCashflowListResult, error)
	ListBillCandidates(context.Context, uuid.UUID, VerificationCreationCandidateFilter) (*FinanceBillListResult, error)
	Create(context.Context, uuid.UUID, uuid.UUID, *FinanceVerification, *AuditEvent) (*FinanceVerification, error)
	Delete(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, uint64, *AuditEvent) error
}
type VerificationUsecase struct {
	repo         VerificationRepo
	exchangeRate *ExchangeRateUsecase
	transactor   Transactor
	logger       *slog.Logger
}

func NewVerificationUsecase(r VerificationRepo, exchangeRate *ExchangeRateUsecase, transactor Transactor, logger *slog.Logger) *VerificationUsecase {
	return &VerificationUsecase{repo: r, exchangeRate: exchangeRate, transactor: transactor, logger: logger}
}
func (u *VerificationUsecase) List(ctx context.Context, org uuid.UUID, f VerificationFilter) (*VerificationListResult, error) {
	return u.ListScoped(ctx, []uuid.UUID{org}, f)
}
func (u *VerificationUsecase) ListScoped(ctx context.Context, organizationIDs []uuid.UUID, f VerificationFilter) (*VerificationListResult, error) {
	f.Keyword = strings.TrimSpace(f.Keyword)
	if !validFinanceOrganizationIDs(organizationIDs) || !ValidListPagination(f.Page, f.PageSize) || (f.Direction != "" && f.Direction != OrderFeeReceivable && f.Direction != OrderFeePayable) {
		return nil, ErrVerificationInvalid
	}
	return u.repo.ListScoped(ctx, organizationIDs, f)
}

func (u *VerificationUsecase) GetScoped(ctx context.Context, organizationIDs []uuid.UUID, id uuid.UUID) (*FinanceVerification, error) {
	if !validFinanceOrganizationIDs(organizationIDs) || id == uuid.Nil {
		return nil, ErrVerificationInvalid
	}
	return u.repo.GetScoped(ctx, organizationIDs, id)
}

func (u *VerificationUsecase) LoadCashflowContextScoped(ctx context.Context, organizationIDs []uuid.UUID, id uuid.UUID) (*FinanceCashflow, error) {
	if !validFinanceOrganizationIDs(organizationIDs) || id == uuid.Nil {
		return nil, ErrVerificationInvalid
	}
	return u.repo.LoadCashflowContextScoped(ctx, organizationIDs, id)
}

func normalizeVerificationCandidateFilter(organizationID uuid.UUID, filter VerificationCreationCandidateFilter) (VerificationCreationCandidateFilter, error) {
	filter.Currency = strings.ToUpper(strings.TrimSpace(filter.Currency))
	filter.Keyword = strings.TrimSpace(filter.Keyword)
	if organizationID == uuid.Nil || filter.SettlementPartyID == uuid.Nil ||
		!ValidListPagination(filter.Page, filter.PageSize) || utf8.RuneCountInString(filter.Keyword) > 100 ||
		(filter.Direction != OrderFeeReceivable && filter.Direction != OrderFeePayable) ||
		!financeBillCurrencyPattern.MatchString(filter.Currency) {
		return filter, ErrVerificationInvalid
	}
	return filter, nil
}

func (u *VerificationUsecase) ListCashflowCandidates(ctx context.Context, organizationID uuid.UUID, filter VerificationCreationCandidateFilter) (*FinanceCashflowListResult, error) {
	filter, err := normalizeVerificationCandidateFilter(organizationID, filter)
	if err != nil {
		return nil, err
	}
	return u.repo.ListCashflowCandidates(ctx, organizationID, filter)
}

func (u *VerificationUsecase) ListBillCandidates(ctx context.Context, organizationID uuid.UUID, filter VerificationCreationCandidateFilter) (*FinanceBillListResult, error) {
	filter, err := normalizeVerificationCandidateFilter(organizationID, filter)
	if err != nil {
		return nil, err
	}
	return u.repo.ListBillCandidates(ctx, organizationID, filter)
}

func (u *VerificationUsecase) Create(ctx context.Context, org, actor uuid.UUID, in CreateVerificationInput) (*FinanceVerification, error) {
	return u.create(ctx, org, actor, in, true)
}

// CreateWithinTransaction 仅写入或回放身份，供建账组合在同一外层事务内调用。
func (u *VerificationUsecase) CreateWithinTransaction(ctx context.Context, org, actor uuid.UUID, in CreateVerificationInput) (uuid.UUID, error) {
	created, err := u.create(ctx, org, actor, in, false)
	if err != nil {
		return uuid.Nil, err
	}
	return created.ID, nil
}

// LockCashflowsWithinTransaction 固定整个原子单元的既有资金锁序，避免多条核销反序。
func (u *VerificationUsecase) LockCashflowsWithinTransaction(ctx context.Context, org uuid.UUID, ids []uuid.UUID) error {
	if org == uuid.Nil {
		return ErrVerificationInvalid
	}
	return u.repo.LockCashflows(ctx, org, ids)
}

// create 的组合写路径只返回事务内已写入对象，完整响应由外层提交后重读。
func (u *VerificationUsecase) create(ctx context.Context, org, actor uuid.UUID, in CreateVerificationInput, readResponse bool) (*FinanceVerification, error) {
	in.IdempotencyKey = strings.TrimSpace(in.IdempotencyKey)
	in.Note = normalizedOptionalFinanceString(in.Note)
	if org == uuid.Nil || actor == uuid.Nil || len(in.Allocations) == 0 || len(in.Allocations) > 500 || !validFinanceDate(in.VerificationDate) || in.IdempotencyKey == "" || utf8.RuneCountInString(in.IdempotencyKey) > 128 || (in.Note != nil && utf8.RuneCountInString(*in.Note) > 500) {
		return nil, ErrVerificationInvalid
	}
	id := uuid.Must(uuid.NewV7())
	v := &FinanceVerification{ID: id, OrganizationID: org, IdempotencyKey: in.IdempotencyKey, VerificationDate: in.VerificationDate, Note: in.Note, Version: 1, Allocations: in.Allocations}
	seen := make(map[string]struct{}, len(v.Allocations))
	for _, a := range v.Allocations {
		if a == nil || a.CashflowID == uuid.Nil || a.BillID == uuid.Nil || !validFinanceSettlementAmount(a.Amount) {
			return nil, ErrVerificationInvalid
		}
		pair := a.CashflowID.String() + ":" + a.BillID.String()
		if _, exists := seen[pair]; exists {
			return nil, ErrVerificationInvalid
		}
		seen[pair] = struct{}{}
		a.ID = uuid.Must(uuid.NewV7())
		a.VerificationID = id
		v.Amount = v.Amount.Add(a.Amount)
	}
	if !validFinanceSettlementAmount(v.Amount) {
		return nil, ErrVerificationInvalid
	}
	if u.exchangeRate == nil {
		return nil, ErrVerificationInvalid
	}
	var created *FinanceVerification
	err := u.transactor.WithinTransaction(ctx, func(txCtx context.Context) error {
		old, transactionErr := u.repo.GetByKey(txCtx, org, in.IdempotencyKey)
		if transactionErr != nil {
			return transactionErr
		}
		if old != nil {
			if !sameVerificationIntent(old, in) {
				return ErrVerificationIdempotency
			}
			created = old
			return nil
		}
		// 核销记录只能包含同一收付方向和币种；实际方向由仓储在锁内校验。
		// 先取首笔资金流水确定方向和币种，随后锁内再次核对全部分摊。
		firstCashflow, transactionErr := u.repo.LoadCashflowContext(txCtx, org, v.Allocations[0].CashflowID)
		if transactionErr != nil {
			return transactionErr
		}
		baseCurrency, transactionErr := u.exchangeRate.BaseCurrency(txCtx, org)
		if transactionErr != nil {
			return transactionErr
		}
		v.Direction = firstCashflow.Direction
		v.Currency = firstCashflow.Currency
		v.BaseCurrency = baseCurrency
		// 单头本位币金额严格等于行级流水本位币合计；核销不再解析汇率，由仓储在
		// 计算分摊时累加 cashflow_base_amount 回填。
		created, transactionErr = u.repo.Create(txCtx, org, actor, v, verifyAudit(org, actor, id, "finance.verification.create"))
		return transactionErr
	})
	if err == nil {
		if !readResponse {
			return created, nil
		}
		return u.repo.Get(ctx, org, created.ID)
	}
	if !readResponse {
		return nil, err
	}
	old, lookupErr := u.repo.GetByKey(ctx, org, in.IdempotencyKey)
	if lookupErr == nil && old != nil && sameVerificationIntent(old, in) {
		return old, nil
	}
	return nil, err
}

// 流水和核销金额与 numeric(28,8) 的持久化精度一致，禁止写入时静默舍入。
func validFinanceSettlementAmount(amount decimal.Decimal) bool {
	return amount.IsPositive() && amount.Exponent() >= -8 && amount.Exponent() <= 20 && amount.LessThan(decimal.New(1, 20))
}

// CalculateVerificationAllocationAmounts 计算无既有分摊时的核销本位币和汇兑损益。
func CalculateVerificationAllocationAmounts(direction OrderFeeDirection, amount, billTotal, billBaseTotal, cashflowTotal, cashflowBaseTotal decimal.Decimal) (billBase, cashflowBase, gainLoss decimal.Decimal, err error) {
	return CalculateVerificationAllocationAmountsWithUsage(direction, amount, billTotal, billBaseTotal, cashflowTotal, cashflowBaseTotal, decimal.Zero, decimal.Zero, decimal.Zero, decimal.Zero)
}

// CalculateVerificationAllocationAmountsWithUsage 使用锁内读到的既有分摊计算本次金额。
func CalculateVerificationAllocationAmountsWithUsage(
	direction OrderFeeDirection,
	amount, billTotal, billBaseTotal, cashflowTotal, cashflowBaseTotal decimal.Decimal,
	billUsed, billBaseUsed, cashflowUsed, cashflowBaseUsed decimal.Decimal,
) (billBase, cashflowBase, gainLoss decimal.Decimal, err error) {
	if direction != OrderFeeReceivable && direction != OrderFeePayable {
		return decimal.Zero, decimal.Zero, decimal.Zero, ErrVerificationInvalid
	}
	billBase, ok := allocateFinanceBase(amount, billTotal, billBaseTotal, billUsed, billBaseUsed)
	if !ok {
		return decimal.Zero, decimal.Zero, decimal.Zero, ErrVerificationBalance
	}
	cashflowBase, ok = allocateFinanceBase(amount, cashflowTotal, cashflowBaseTotal, cashflowUsed, cashflowBaseUsed)
	if !ok {
		return decimal.Zero, decimal.Zero, decimal.Zero, ErrVerificationBalance
	}
	gainLoss = cashflowBase.Sub(billBase)
	if direction == OrderFeePayable {
		gainLoss = gainLoss.Neg()
	}
	return billBase, cashflowBase, gainLoss, nil
}

// allocateFinanceBase 用累计原币计算本位币目标，再扣掉已经分摊的本位币。
// 不同结算来源或已释放的发票可能偏离累计目标，单次分摊仍须落在零与本位币余量之间。
func allocateFinanceBase(amount, total, baseTotal, used, baseUsed decimal.Decimal) (decimal.Decimal, bool) {
	cumulative := used.Add(amount)
	remaining := baseTotal.Sub(baseUsed)
	if !amount.IsPositive() || used.IsNegative() || baseUsed.IsNegative() || cumulative.GreaterThan(total) || remaining.IsNegative() {
		return decimal.Zero, false
	}
	if cumulative.Equal(total) {
		return remaining, true
	}
	// 直接比较除法余数，在第八位做银行家舍入，避免先舍入商再判定中点。
	quotient, remainder := baseTotal.Mul(cumulative).QuoRem(total, 8)
	unit := decimal.New(1, -8)
	cmp := remainder.Add(remainder).Cmp(total.Mul(unit))
	if cmp > 0 || (cmp == 0 && quotient.Coefficient().Bit(0) == 1) {
		quotient = quotient.Add(unit)
	}
	return decimal.Max(decimal.Zero, decimal.Min(remaining, quotient.Sub(baseUsed))), true
}

func sameVerificationIntent(old *FinanceVerification, in CreateVerificationInput) bool {
	if old == nil || old.VerificationDate != in.VerificationDate || !stringPointersEqual(old.Note, in.Note) || len(old.Allocations) != len(in.Allocations) {
		return false
	}
	oldKeys := make([]string, 0, len(old.Allocations))
	newKeys := make([]string, 0, len(in.Allocations))
	for _, a := range old.Allocations {
		oldKeys = append(oldKeys, a.CashflowID.String()+":"+a.BillID.String()+":"+a.Amount.StringFixed(8))
	}
	for _, a := range in.Allocations {
		if a == nil {
			return false
		}
		newKeys = append(newKeys, a.CashflowID.String()+":"+a.BillID.String()+":"+a.Amount.StringFixed(8))
	}
	sort.Strings(oldKeys)
	sort.Strings(newKeys)
	for i := range oldKeys {
		if oldKeys[i] != newKeys[i] {
			return false
		}
	}
	return true
}
func (u *VerificationUsecase) Delete(ctx context.Context, org, actor, id uuid.UUID, version uint64) error {
	if org == uuid.Nil || actor == uuid.Nil || id == uuid.Nil || version == 0 {
		return ErrVerificationInvalid
	}
	return u.repo.Delete(ctx, org, id, actor, version, verifyAudit(org, actor, id, "finance.verification.delete"))
}

func verifyAudit(org, actor, id uuid.UUID, action string) *AuditEvent {
	return &AuditEvent{OrganizationID: &org, UserID: &actor, Action: action, Result: "success", ResourceType: "finance_verification", ResourceID: id.String()}
}
