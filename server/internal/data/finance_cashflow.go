package data

import (
	"context"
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
	p := []predicate.FinanceCashflow{cash.OrganizationIDIn(organizationIDs...)}
	if f.Keyword != "" {
		p = append(p, cash.Or(cash.FlowNoContainsFold(f.Keyword), cash.SettlementPartyNameContainsFold(f.Keyword), cash.SearchKeywordsContainsFold(f.Keyword), cash.BankReferenceNoContainsFold(f.Keyword), cash.HasSettlementPartyWith(financePartyKeywordPredicate(f.Keyword))))
	}
	if f.Direction != "" {
		p = append(p, cash.DirectionEQ(cash.Direction(f.Direction)))
	}
	if f.Status != "" {
		p = append(p, cash.StatusEQ(cash.Status(f.Status)))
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
	summaryPredicates := append([]predicate.FinanceCashflow{}, p...)
	summaryPredicates = append(summaryPredicates, cash.StatusEQ(cash.StatusCONFIRMED))
	summaryQuery := client.FinanceCashflow.Query().WithOrganization().Where(summaryPredicates...)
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
	allocations, e := client.FinanceVerificationAllocation.Query().
		Where(allocation.ActiveEQ(true), allocation.HasCashflowWith(summaryPredicates...)).
		WithCashflow(func(query *ent.FinanceCashflowQuery) {
			query.Select(cash.FieldID, cash.FieldBaseCurrency)
		}).All(ctx)
	if e != nil {
		return nil, e
	}
	for _, item := range allocations {
		amount, parseErr := decimalOf(item.CashflowBaseAmount)
		if parseErr != nil {
			return nil, parseErr
		}
		cashflow, edgeErr := item.Edges.CashflowOrErr()
		if edgeErr != nil {
			return nil, edgeErr
		}
		bucket := financeBaseCurrencyAmountFor(amountsByBaseCurrency, cashflow.BaseCurrency)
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
	allocations, err := client.FinanceVerificationAllocation.Query().Where(allocation.CashflowIDIn(ids...), allocation.ActiveEQ(true)).WithVerification().Order(allocation.ByID()).All(ctx)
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
		// 取消与服务端拦截同口径：存在有效核销分摊即不能取消，列出需先反核销的单据。
		if item.Edges.Verification != nil {
			step := "反核销 " + item.Edges.Verification.VerificationNo
			if !slices.Contains(blocked[item.CashflowID], step) {
				blocked[item.CashflowID] = append(blocked[item.CashflowID], step)
			}
		}
	}
	for _, cashflow := range cashflows {
		cashflow.CancelBlockedReason = ""
		if steps := blocked[cashflow.ID]; len(steps) > 0 {
			cashflow.CancelBlockedReason = "请先" + strings.Join(steps, "、") + "，再取消流水"
		}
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
			builder.WriteString(" AND fva.active = TRUE AND fv.status = ").Arg(financeverification.StatusACTIVE)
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
		_, saveErr := tx.FinanceCashflow.Create().SetID(v.ID).SetOrganizationID(v.OrganizationID).SetFlowNo(v.FlowNo).SetIdempotencyKey(v.IdempotencyKey).SetDirection(cash.Direction(v.Direction)).SetStatus(cash.StatusDRAFT).SetSettlementPartyID(v.SettlementPartyID).SetSettlementPartyName(v.SettlementPartyName).SetCurrency(v.Currency).SetAmount(v.Amount.StringFixed(8)).SetExchangeRate(v.ExchangeRate.StringFixed(8)).SetExchangeRateSource(cash.ExchangeRateSource(v.ExchangeRateSource)).SetExchangeRateDate(v.ExchangeRateDate).SetNillableExchangeRateSettingID(v.ExchangeRateSettingID).SetBaseCurrency(v.BaseCurrency).SetBaseAmount(v.BaseAmount.StringFixed(8)).SetTransactionDate(v.TransactionDate).SetOurAccount(v.OurAccount).SetNillableCounterpartyAccount(v.CounterpartyAccount).SetPaymentMethod(v.PaymentMethod).SetNillableBankReferenceNo(v.BankReferenceNo).SetNillableNote(v.Note).SetVersion(1).Save(ctx)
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

func (r *financeCashflowRepo) Confirm(ctx context.Context, org, id, actor uuid.UUID, v uint64, a *biz.AuditEvent) (*biz.FinanceCashflow, error) {
	return r.transition(ctx, org, id, actor, v, "", true, a)
}
func (r *financeCashflowRepo) Cancel(ctx context.Context, org, id, actor uuid.UUID, v uint64, reason string, a *biz.AuditEvent) (*biz.FinanceCashflow, error) {
	return r.transition(ctx, org, id, actor, v, reason, false, a)
}
func (r *financeCashflowRepo) transition(ctx context.Context, org, id, actor uuid.UUID, v uint64, reason string, confirm bool, a *biz.AuditEvent) (*biz.FinanceCashflow, error) {
	var written *biz.FinanceCashflow
	e := r.data.WithTx(ctx, func(tx *ent.Tx) error {
		x, queryErr := tx.FinanceCashflow.Query().Where(cash.IDEQ(id), cash.OrganizationIDEQ(org)).ForUpdate().Only(ctx)
		if queryErr != nil {
			return mapEntError(queryErr, biz.ErrFinanceCashflowNotFound, nil)
		}
		if x.Version != v {
			return biz.ErrFinanceCashflowVersionConflict
		}
		now := time.Now()
		u := tx.FinanceCashflow.UpdateOneID(id).SetVersion(v + 1)
		if confirm {
			if x.Status != cash.StatusDRAFT {
				return biz.ErrFinanceCashflowInvalidTransition
			}
			u.SetStatus(cash.StatusCONFIRMED).SetConfirmedAt(now).SetConfirmedBy(actor)
		} else {
			if x.Status == cash.StatusCANCELLED {
				return biz.ErrFinanceCashflowInvalidTransition
			}
			used, checkErr := tx.FinanceVerificationAllocation.Query().Where(allocation.CashflowIDEQ(id), allocation.ActiveEQ(true)).Exist(ctx)
			if checkErr != nil {
				return checkErr
			}
			if used {
				return biz.ErrFinanceCashflowInvalidTransition
			}
			u.SetStatus(cash.StatusCANCELLED).SetCancelledAt(now).SetCancelledBy(actor).SetCancellationReason(reason)
		}
		updated, saveErr := u.Save(ctx)
		if saveErr != nil {
			return saveErr
		}
		written, saveErr = cashflowToBiz(updated)
		if saveErr != nil {
			return saveErr
		}
		return writeAudit(ctx, tx.AuditLog, a)
	})
	if e != nil {
		return nil, e
	}
	if _, transactional := transactionFromContext(ctx); transactional {
		return written, nil
	}
	return r.Get(ctx, org, id)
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
	result := &biz.FinanceCashflow{ID: x.ID, OrganizationID: x.OrganizationID, FlowNo: x.FlowNo, IdempotencyKey: x.IdempotencyKey, Direction: biz.OrderFeeDirection(x.Direction), Status: biz.FinanceCashflowStatus(x.Status), SettlementPartyID: x.SettlementPartyID, SettlementPartyName: x.SettlementPartyName, Currency: x.Currency, Amount: amount, ExchangeRate: rate, ExchangeRateSource: string(x.ExchangeRateSource), ExchangeRateDate: x.ExchangeRateDate, ExchangeRateSettingID: x.ExchangeRateSettingID, BaseCurrency: x.BaseCurrency, BaseAmount: base, TransactionDate: x.TransactionDate, OurAccount: x.OurAccount, CounterpartyAccount: x.CounterpartyAccount, PaymentMethod: x.PaymentMethod, BankReferenceNo: x.BankReferenceNo, Note: x.Note, Version: x.Version, ConfirmedAt: x.ConfirmedAt, ConfirmedBy: x.ConfirmedBy, CancelledAt: x.CancelledAt, CancelledBy: x.CancelledBy, CancellationReason: x.CancellationReason, CreatedAt: x.CreatedAt, UpdatedAt: x.UpdatedAt}
	if organization, edgeErr := x.Edges.OrganizationOrErr(); edgeErr == nil {
		result.OrganizationName = organization.Name
	}
	return result, nil
}

var _ biz.FinanceCashflowRepo = (*financeCashflowRepo)(nil)
