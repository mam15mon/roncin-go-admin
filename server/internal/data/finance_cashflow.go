package data

import (
	"context"

	"github.com/go-kratos/kratos/v3/errors"
	"slices"
	"strings"
	"time"

	entsql "entgo.io/ent/dialect/sql"
	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	cash "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecashflow"
	financeverification "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeverification"
	allocation "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeverificationallocation"
	partner "github.com/roncin/roncin-go-admin/server/internal/data/ent/partner"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/predicate"
	"github.com/shopspring/decimal"
)

type financeCashflowRepo struct{ data *Data }

type financeCashflowSummaryRow struct {
	Direction    string `json:"direction"`
	BaseCurrency string `json:"base_currency"`
	BaseAmount   string `json:"base_amount"`
}

func NewFinanceCashflowRepo(d *Data) biz.FinanceCashflowRepo { return &financeCashflowRepo{d} }
func (r *financeCashflowRepo) List(ctx context.Context, org uuid.UUID, f biz.FinanceCashflowFilter) (*biz.FinanceCashflowListResult, error) {
	return r.ListScoped(ctx, []uuid.UUID{org}, f)
}
func (r *financeCashflowRepo) ListScoped(ctx context.Context, organizationIDs []uuid.UUID, f biz.FinanceCashflowFilter) (*biz.FinanceCashflowListResult, error) {
	var result *biz.FinanceCashflowListResult
	err := r.data.withReadSnapshot(ctx, func(readCtx context.Context) error {
		var err error
		result, err = r.listScopedSnapshot(readCtx, organizationIDs, f)
		return err
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

func (r *financeCashflowRepo) listScopedSnapshot(ctx context.Context, organizationIDs []uuid.UUID, f biz.FinanceCashflowFilter) (*biz.FinanceCashflowListResult, error) {
	p := []predicate.FinanceCashflow{cash.OrganizationIDIn(organizationIDs...)}
	if f.Keyword != "" {
		p = append(p, cash.Or(cash.FlowNoContainsFold(f.Keyword), cash.SettlementPartyNameContainsFold(f.Keyword), cash.SearchKeywordsContainsFold(f.Keyword), cash.BankReferenceNoContainsFold(f.Keyword), cash.HasSettlementPartyWith(financePartyKeywordPredicate(f.Keyword))))
	}
	if f.Direction != "" {
		p = append(p, cash.DirectionEQ(cash.Direction(f.Direction)))
	}
	if f.SettlementPartyID != nil {
		p = append(p, cash.SettlementPartyIDEQ(*f.SettlementPartyID))
	}
	if f.Currency != "" {
		p = append(p, cash.CurrencyEQ(f.Currency))
	}
	if f.OnlyUnverified {
		p = append(p, cashflowUnverifiedPredicate())
	}
	client, clientErr := r.data.client(ctx)
	if clientErr != nil {
		return nil, clientErr
	}
	q := client.FinanceCashflow.Query().WithOrganization().Where(p...)
	matchedSummary, matchedErr := loadFinanceLedgerMatchedSummary(ctx, q.Clone().GroupBy(cash.FieldDirection, cash.FieldCurrency, cash.FieldBaseCurrency).Aggregate(financeLedgerMatchedAggregates(cash.FieldAmount, cash.FieldBaseAmount)...).Scan)
	if matchedErr != nil {
		return nil, matchedErr
	}

	n := int(matchedSummary.Count)
	var e error
	summaryQuery := q.Clone()
	summaryRows := make([]financeCashflowSummaryRow, 0)
	if e := summaryQuery.Clone().
		GroupBy(cash.FieldDirection, cash.FieldBaseCurrency).
		Aggregate(ent.As(ent.Sum(cash.FieldBaseAmount), "base_amount")).
		Scan(ctx, &summaryRows); e != nil {
		return nil, e
	}
	summary := biz.FinanceCashflowSummary{}
	amountsByBaseCurrency := make(map[string]*biz.FinanceBaseCurrencyAmount, len(summaryRows))
	for _, row := range summaryRows {
		value, parseErr := decimalOf(row.BaseAmount)
		if parseErr != nil {
			return nil, parseErr
		}
		bucket := financeBaseCurrencyAmountFor(amountsByBaseCurrency, row.BaseCurrency)
		if row.Direction == string(cash.DirectionRECEIVABLE) {
			bucket.ReceivableBaseAmount = bucket.ReceivableBaseAmount.Add(value)
		} else {
			bucket.PayableBaseAmount = bucket.PayableBaseAmount.Add(value)
		}
	}
	for _, bucket := range amountsByBaseCurrency {
		bucket.UnverifiedBaseAmount = bucket.ReceivableBaseAmount.Add(bucket.PayableBaseAmount)
	}
	var allocatedRows []financeCashflowSummaryRow
	if err := client.FinanceCashflow.Query().Where(p...).GroupBy(cash.FieldBaseCurrency).
		Aggregate(func(selector *entsql.Selector) string {
			allocations := entsql.Table(allocation.Table)
			selector.Join(allocations).On(selector.C(cash.FieldID), allocations.C(allocation.FieldCashflowID))
			return entsql.As(entsql.Sum(allocations.C(allocation.FieldCashflowBaseAmount)), "base_amount")
		}).Scan(ctx, &allocatedRows); err != nil {
		return nil, err
	}
	for _, row := range allocatedRows {
		amount, parseErr := decimalOf(row.BaseAmount)
		if parseErr != nil {
			return nil, parseErr
		}
		bucket := financeBaseCurrencyAmountFor(amountsByBaseCurrency, row.BaseCurrency)
		bucket.UnverifiedBaseAmount = bucket.UnverifiedBaseAmount.Sub(amount)
	}
	summary.AmountsByBaseCurrency = financeBaseCurrencyAmountItems(amountsByBaseCurrency)
	xs, e := q.Order(cash.ByTransactionDate(entsql.OrderDesc()), cash.ByCreatedAt(entsql.OrderDesc()), cash.ByID(entsql.OrderDesc())).Offset((f.Page - 1) * f.PageSize).Limit(f.PageSize).All(ctx)
	if e != nil {
		return nil, e
	}
	out := &biz.FinanceCashflowListResult{MatchedSummary: matchedSummary, Items: make([]*biz.FinanceCashflow, 0, len(xs)), Total: int64(n), Summary: summary}
	for _, x := range xs {
		v, e := cashflowToBiz(x)
		if e != nil {
			return nil, e
		}
		out.Items = append(out.Items, v)
	}
	if e = r.enrichVerificationAmounts(ctx, out.Items); e != nil {
		return nil, e
	}
	return out, nil
}
func (r *financeCashflowRepo) Get(ctx context.Context, org, id uuid.UUID) (*biz.FinanceCashflow, error) {
	return r.GetScoped(ctx, []uuid.UUID{org}, id)
}
func (r *financeCashflowRepo) GetScoped(ctx context.Context, organizationIDs []uuid.UUID, id uuid.UUID) (*biz.FinanceCashflow, error) {
	client, clientErr := r.data.client(ctx)
	if clientErr != nil {
		return nil, clientErr
	}
	x, e := client.FinanceCashflow.Query().WithOrganization().Where(cash.IDEQ(id), cash.OrganizationIDIn(organizationIDs...)).Only(ctx)
	if e != nil {
		return nil, mapEntError(e, biz.ErrFinanceCashflowNotFound, nil)
	}
	v, e := cashflowToBiz(x)
	if e != nil {
		return nil, e
	}
	if e = r.enrichVerificationAmounts(ctx, []*biz.FinanceCashflow{v}); e != nil {
		return nil, e
	}
	return v, nil
}

func (r *financeCashflowRepo) enrichVerificationAmounts(ctx context.Context, cashflows []*biz.FinanceCashflow) error {
	if len(cashflows) == 0 {
		return nil
	}
	ids := make([]uuid.UUID, 0, len(cashflows))
	byID := make(map[uuid.UUID]*biz.FinanceCashflow, len(cashflows))
	for _, cashflow := range cashflows {
		ids = append(ids, cashflow.ID)
		byID[cashflow.ID] = cashflow
		cashflow.VerifiedAmount = decimal.Zero
		cashflow.UnverifiedAmount = cashflow.Amount
	}
	client, clientErr := r.data.client(ctx)
	if clientErr != nil {
		return clientErr
	}
	allocations, err := client.FinanceVerificationAllocation.Query().Where(allocation.CashflowIDIn(ids...)).WithVerification().Order(allocation.ByID()).All(ctx)
	if err != nil {
		return err
	}
	blocked := map[uuid.UUID][]string{}
	for _, item := range allocations {
		amount, err := decimalOf(item.Amount)
		if err != nil {
			return err
		}
		cashflow := byID[item.CashflowID]
		cashflow.VerifiedAmount = cashflow.VerifiedAmount.Add(amount)
		if item.Edges.Verification != nil {
			step := item.Edges.Verification.VerificationNo
			if !slices.Contains(blocked[item.CashflowID], step) {
				blocked[item.CashflowID] = append(blocked[item.CashflowID], step)
			}
		}
	}
	for _, cashflow := range cashflows {
		cashflow.CanDelete = len(blocked[cashflow.ID]) == 0
		cashflow.DeleteBlockedReason = cashflowDeletionReason(blocked[cashflow.ID])
		cashflow.VerifiedAmount = cashflow.VerifiedAmount.Round(8)
		cashflow.UnverifiedAmount = cashflow.Amount.Sub(cashflow.VerifiedAmount).Round(8)
		if cashflow.UnverifiedAmount.IsNegative() {
			cashflow.UnverifiedAmount = decimal.Zero
		}
	}
	return nil
}

// cashflowUnverifiedPredicate 是资金流水「未核销完」的 SQL 侧定义：
// 流水金额 > 有效核销分摊合计（allocation active 且父核销单 ACTIVE，原值比较，不钳负）。
// 展示侧的等价定义在 enrichVerificationAmounts（UnverifiedAmount 负值钳零），两处口径须同步维护。
// 谓词必须进入 Count 与分页 Query 的共用条件，保证候选过滤发生在 LIMIT 之前。
func cashflowUnverifiedPredicate() predicate.FinanceCashflow {
	return func(selector *entsql.Selector) {
		cashflowID := selector.C(cash.FieldID)
		amount := selector.C(cash.FieldAmount)
		selector.Where(entsql.P(func(builder *entsql.Builder) {
			builder.WriteString("(")
			builder.Ident(amount)
			builder.WriteString(" > COALESCE((SELECT SUM(fva.amount) FROM finance_verification_allocations AS fva JOIN finance_verifications AS fv ON fv.id = fva.verification_id WHERE fva.cashflow_id = ")
			builder.Ident(cashflowID)
			builder.WriteString("), 0))")
		}))
	}
}

func (r *financeCashflowRepo) GetByIdempotencyKey(ctx context.Context, org uuid.UUID, key string) (*biz.FinanceCashflow, error) {
	client, clientErr := r.data.client(ctx)
	if clientErr != nil {
		return nil, clientErr
	}
	x, e := client.FinanceCashflow.Query().WithOrganization().Where(cash.OrganizationIDEQ(org), cash.IdempotencyKeyEQ(key)).Only(ctx)
	if ent.IsNotFound(e) {
		return nil, nil
	}
	if e != nil {
		return nil, e
	}
	return cashflowToBiz(x)
}
func (r *financeCashflowRepo) ResolveParty(ctx context.Context, org, id uuid.UUID) (string, bool, error) {
	client, clientErr := r.data.client(ctx)
	if clientErr != nil {
		return "", false, clientErr
	}
	x, e := client.Partner.Query().Where(partner.IDEQ(id), partner.OrganizationIDEQ(org), partner.EnabledEQ(true)).Only(ctx)
	if e != nil {
		return "", false, mapEntError(e, biz.ErrOrderFeePartyInvalid, nil)
	}
	return x.LegalName, x.IsCasual, nil
}
func (r *financeCashflowRepo) Create(ctx context.Context, v *biz.FinanceCashflow, a *biz.AuditEvent) (*biz.FinanceCashflow, error) {
	e := r.data.WithTx(ctx, func(tx *ent.Tx) error {
		now := time.Now().UTC()
		rule, sequence, allocateErr := allocateNumberInTx(ctx, tx, v.OrganizationID, biz.DocumentTypeReceiptPayment, now)
		if allocateErr != nil {
			return allocateErr
		}
		var formatErr error
		v.FlowNo, formatErr = biz.FormatAllocatedNumber(now, rule, sequence, "")
		if formatErr != nil {
			return formatErr
		}
		_, saveErr := tx.FinanceCashflow.Create().SetID(v.ID).SetOrganizationID(v.OrganizationID).SetFlowNo(v.FlowNo).SetIdempotencyKey(v.IdempotencyKey).SetDirection(cash.Direction(v.Direction)).SetSettlementPartyID(v.SettlementPartyID).SetSettlementPartyName(v.SettlementPartyName).SetCurrency(v.Currency).SetAmount(v.Amount.StringFixed(8)).SetExchangeRate(v.ExchangeRate.StringFixed(8)).SetExchangeRateSource(cash.ExchangeRateSource(v.ExchangeRateSource)).SetExchangeRateDate(v.ExchangeRateDate).SetNillableExchangeRateSettingID(v.ExchangeRateSettingID).SetBaseCurrency(v.BaseCurrency).SetBaseAmount(v.BaseAmount.StringFixed(8)).SetTransactionDate(v.TransactionDate).SetOurAccount(v.OurAccount).SetNillableCounterpartyAccount(v.CounterpartyAccount).SetPaymentMethod(v.PaymentMethod).SetNillableBankReferenceNo(v.BankReferenceNo).SetNillableNote(v.Note).SetVersion(1).Save(ctx)
		if saveErr != nil {
			return mapEntConstraint(saveErr, "financecashflow_organization_id_idempotency_key", biz.ErrFinanceCashflowIdempotencyConflict)
		}
		return writeAudit(ctx, tx.AuditLog, a)
	})
	if e != nil {
		return nil, e
	}
	if _, transactional := transactionFromContext(ctx); transactional {
		return v, nil
	}
	return r.Get(ctx, v.OrganizationID, v.ID)
}

func cashflowDeletionReason(verificationNos []string) string {
	if len(verificationNos) == 0 {
		return ""
	}
	slices.Sort(verificationNos)
	return "请先删除核销 " + strings.Join(verificationNos, "、") + "，再删除流水"
}

func (r *financeCashflowRepo) Delete(ctx context.Context, organizationIDs []uuid.UUID, id, actor uuid.UUID, version uint64) error {
	return r.data.WithTx(ctx, func(tx *ent.Tx) error {
		item, err := tx.FinanceCashflow.Query().Where(cash.IDEQ(id), cash.OrganizationIDIn(organizationIDs...)).ForUpdate().Only(ctx)
		if err != nil {
			return mapEntError(err, biz.ErrFinanceCashflowNotFound, nil)
		}
		if item.Version != version {
			return biz.ErrFinanceCashflowVersionConflict
		}
		numbers, err := tx.FinanceVerification.Query().
			Where(financeverification.HasAllocationsWith(allocation.CashflowIDEQ(id))).
			Select(financeverification.FieldVerificationNo).Strings(ctx)
		if err != nil {
			return err
		}
		if reason := cashflowDeletionReason(numbers); reason != "" {
			return errors.Conflict(biz.ErrFinanceCashflowDeleteBlocked.Reason, reason)
		}
		if err := tx.FinanceCashflow.DeleteOne(item).Exec(ctx); err != nil {
			return mapEntError(err, biz.ErrFinanceCashflowNotFound, biz.ErrFinanceCashflowDeleteBlocked)
		}
		return writeAudit(ctx, tx.AuditLog, &biz.AuditEvent{
			OrganizationID: &item.OrganizationID, UserID: &actor,
			Action: "finance.cashflow.delete", Result: "success",
			ResourceType: "finance_cashflow", ResourceID: item.ID.String(),
			Details: map[string]string{
				"flow_no": item.FlowNo, "direction": string(item.Direction),
				"settlement_party": item.SettlementPartyName, "currency": item.Currency, "amount": item.Amount,
				"transaction_date": item.TransactionDate,
			},
		})
	})
}

func cashflowToBiz(x *ent.FinanceCashflow) (*biz.FinanceCashflow, error) {
	amount, e := decimalOf(x.Amount)
	if e != nil {
		return nil, e
	}
	rate, e := decimalOf(x.ExchangeRate)
	if e != nil {
		return nil, e
	}
	base, e := decimalOf(x.BaseAmount)
	if e != nil {
		return nil, e
	}
	result := &biz.FinanceCashflow{ID: x.ID, OrganizationID: x.OrganizationID, FlowNo: x.FlowNo, IdempotencyKey: x.IdempotencyKey, Direction: biz.OrderFeeDirection(x.Direction), SettlementPartyID: x.SettlementPartyID, SettlementPartyName: x.SettlementPartyName, Currency: x.Currency, Amount: amount, ExchangeRate: rate, ExchangeRateSource: string(x.ExchangeRateSource), ExchangeRateDate: x.ExchangeRateDate, ExchangeRateSettingID: x.ExchangeRateSettingID, BaseCurrency: x.BaseCurrency, BaseAmount: base, TransactionDate: x.TransactionDate, OurAccount: x.OurAccount, CounterpartyAccount: x.CounterpartyAccount, PaymentMethod: x.PaymentMethod, BankReferenceNo: x.BankReferenceNo, Note: x.Note, Version: x.Version, CreatedAt: x.CreatedAt, UpdatedAt: x.UpdatedAt}
	if organization, edgeErr := x.Edges.OrganizationOrErr(); edgeErr == nil {
		result.OrganizationName = organization.Name
	}
	return result, nil
}

var _ biz.FinanceCashflowRepo = (*financeCashflowRepo)(nil)
