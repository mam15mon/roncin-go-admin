package data

import (
	"context"
	kratoserrors "github.com/go-kratos/kratos/v3/errors"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	entsql "entgo.io/ent/dialect/sql"
	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	bill "github.com/roncin/roncin-go-admin/server/internal/data/ent/financebill"
	cash "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecashflow"
	nettingallocent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financenettingallocation"
	ver "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeverification"
	alloc "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeverificationallocation"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/predicate"
	"github.com/shopspring/decimal"
)

type verificationRepo struct{ data *Data }

type verificationSummaryRow struct {
	Direction    string `json:"direction"`
	BaseCurrency string `json:"base_currency"`
	BaseAmount   string `json:"base_amount"`
}

func NewVerificationRepo(d *Data) biz.VerificationRepo { return &verificationRepo{d} }
func (r *verificationRepo) withAll(q *ent.FinanceVerificationQuery) *ent.FinanceVerificationQuery {
	return q.WithAllocations(func(x *ent.FinanceVerificationAllocationQuery) { x.Order(alloc.ByCreatedAt()) })
}
func (r *verificationRepo) List(ctx context.Context, org uuid.UUID, f biz.VerificationFilter) (*biz.VerificationListResult, error) {
	return r.ListScoped(ctx, []uuid.UUID{org}, f)
}
func (r *verificationRepo) ListScoped(ctx context.Context, organizationIDs []uuid.UUID, f biz.VerificationFilter) (*biz.VerificationListResult, error) {
	var result *biz.VerificationListResult
	err := r.data.withReadSnapshot(ctx, func(readCtx context.Context) error {
		var err error
		result, err = r.listSnapshot(readCtx, organizationIDs, f)
		return err
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

func (r *verificationRepo) listSnapshot(ctx context.Context, organizationIDs []uuid.UUID, f biz.VerificationFilter) (*biz.VerificationListResult, error) {
	p := []predicate.FinanceVerification{ver.OrganizationIDIn(organizationIDs...)}
	if f.Keyword != "" {
		p = append(p, ver.Or(ver.VerificationNoContainsFold(f.Keyword), ver.SettlementPartyNameContainsFold(f.Keyword), ver.SearchKeywordsContainsFold(f.Keyword), ver.HasSettlementPartyWith(financePartyKeywordPredicate(f.Keyword)), ver.HasAllocationsWith(alloc.Or(alloc.BillNoContainsFold(f.Keyword), alloc.CashflowNoContainsFold(f.Keyword)))))
	}
	if f.Direction != "" {
		p = append(p, ver.DirectionEQ(ver.Direction(f.Direction)))
	}
	if f.SettlementPartyID != nil {
		p = append(p, ver.SettlementPartyIDEQ(*f.SettlementPartyID))
	}
	if f.BillID != nil {
		p = append(p, ver.HasAllocationsWith(alloc.BillIDEQ(*f.BillID)))
	}
	client, clientErr := r.data.client(ctx)
	if clientErr != nil {
		return nil, clientErr
	}
	q := client.FinanceVerification.Query().WithOrganization().Where(p...)
	matchedSummary, matchedErr := loadFinanceLedgerMatchedSummary(ctx, q.Clone().GroupBy(ver.FieldDirection, ver.FieldCurrency, ver.FieldBaseCurrency).Aggregate(financeLedgerMatchedAggregates(ver.FieldAmount, ver.FieldBaseAmount)...).Scan)
	if matchedErr != nil {
		return nil, matchedErr
	}

	n := int(matchedSummary.Count)
	var e error
	summaryPredicates := append([]predicate.FinanceVerification{}, p...)
	summaryRows := make([]verificationSummaryRow, 0)
	if e := client.FinanceVerification.Query().Where(summaryPredicates...).
		GroupBy(ver.FieldDirection, ver.FieldBaseCurrency).
		Aggregate(ent.As(ent.Sum(ver.FieldBaseAmount), "base_amount")).
		Scan(ctx, &summaryRows); e != nil {
		return nil, e
	}
	summary := biz.VerificationSummary{}
	amountsByBaseCurrency := make(map[string]*biz.FinanceBaseCurrencyAmount, len(summaryRows))
	for _, row := range summaryRows {
		value, parseErr := decimalOf(row.BaseAmount)
		if parseErr != nil {
			return nil, parseErr
		}
		bucket := financeBaseCurrencyAmountFor(amountsByBaseCurrency, row.BaseCurrency)
		if row.Direction == string(ver.DirectionRECEIVABLE) {
			bucket.ReceivableBaseAmount = bucket.ReceivableBaseAmount.Add(value)
		} else {
			bucket.PayableBaseAmount = bucket.PayableBaseAmount.Add(value)
		}
	}
	summary.AmountsByBaseCurrency = financeBaseCurrencyAmountItems(amountsByBaseCurrency)
	xs, e := r.withAll(q).Order(ver.ByVerificationDate(entsql.OrderDesc()), ver.ByCreatedAt(entsql.OrderDesc()), ver.ByID(entsql.OrderDesc())).Offset((f.Page - 1) * f.PageSize).Limit(f.PageSize).All(ctx)
	if e != nil {
		return nil, e
	}
	out := &biz.VerificationListResult{MatchedSummary: matchedSummary, Items: make([]*biz.FinanceVerification, 0, len(xs)), Total: int64(n), Summary: summary}
	for _, x := range xs {
		v, e := verificationToBiz(x)
		if e != nil {
			return nil, e
		}
		out.Items = append(out.Items, v)
	}
	if err := enrichVerificationDeleteCapabilities(ctx, client, out.Items); err != nil {
		return nil, err
	}
	return out, nil
}
func (r *verificationRepo) Get(ctx context.Context, org, id uuid.UUID) (*biz.FinanceVerification, error) {
	return r.GetScoped(ctx, []uuid.UUID{org}, id)
}
func (r *verificationRepo) GetScoped(ctx context.Context, organizationIDs []uuid.UUID, id uuid.UUID) (*biz.FinanceVerification, error) {
	client, e := r.data.client(ctx)
	if e != nil {
		return nil, e
	}
	x, e := r.withAll(client.FinanceVerification.Query().WithOrganization()).Where(ver.IDEQ(id), ver.OrganizationIDIn(organizationIDs...)).Only(ctx)
	if e != nil {
		return nil, mapEntError(e, biz.ErrVerificationNotFound, nil)
	}
	item, err := verificationToBiz(x)
	if err != nil {
		return nil, err
	}
	if err := enrichVerificationDeleteCapabilities(ctx, client, []*biz.FinanceVerification{item}); err != nil {
		return nil, err
	}
	return item, nil
}
func (r *verificationRepo) GetByKey(ctx context.Context, org uuid.UUID, key string) (*biz.FinanceVerification, error) {
	client, e := r.data.client(ctx)
	if e != nil {
		return nil, e
	}
	x, e := r.withAll(client.FinanceVerification.Query().WithOrganization()).Where(ver.OrganizationIDEQ(org), ver.IdempotencyKeyEQ(key)).Only(ctx)
	if ent.IsNotFound(e) {
		return nil, nil
	}
	if e != nil {
		return nil, e
	}
	return verificationToBiz(x)
}
func (r *verificationRepo) LoadCashflowContext(ctx context.Context, org, id uuid.UUID) (*biz.FinanceCashflow, error) {
	return r.LoadCashflowContextScoped(ctx, []uuid.UUID{org}, id)
}
func (r *verificationRepo) LoadCashflowContextScoped(ctx context.Context, organizationIDs []uuid.UUID, id uuid.UUID) (*biz.FinanceCashflow, error) {
	client, e := r.data.client(ctx)
	if e != nil {
		return nil, e
	}
	x, e := client.FinanceCashflow.Query().WithOrganization().Where(cash.IDEQ(id), cash.OrganizationIDIn(organizationIDs...)).Only(ctx)
	if e != nil {
		return nil, mapEntError(e, biz.ErrFinanceCashflowNotFound, nil)
	}
	return cashflowToBiz(x)
}

// 核销资金和账单候选独立分页，余额谓词在 Count/LIMIT 前执行，total 为完整筛选结果。
func (r *verificationRepo) ListCashflowCandidates(ctx context.Context, organizationID uuid.UUID, filter biz.VerificationCreationCandidateFilter) (*biz.FinanceCashflowListResult, error) {
	return (&financeCashflowRepo{data: r.data}).ListScoped(ctx, []uuid.UUID{organizationID}, biz.FinanceCashflowFilter{
		Page: filter.Page, PageSize: filter.PageSize, Keyword: filter.Keyword,
		Direction:         filter.Direction,
		SettlementPartyID: &filter.SettlementPartyID, Currency: filter.Currency, OnlyUnverified: true,
	})
}

func (r *verificationRepo) ListBillCandidates(ctx context.Context, organizationID uuid.UUID, filter biz.VerificationCreationCandidateFilter) (*biz.FinanceBillListResult, error) {
	return (&financeBillRepo{data: r.data}).List(ctx, []uuid.UUID{organizationID}, biz.FinanceBillFilter{
		Page: filter.Page, PageSize: filter.PageSize, Keyword: filter.Keyword,
		Direction:         filter.Direction,
		SettlementPartyID: &filter.SettlementPartyID, Currency: filter.Currency, OnlyUnsettled: true,
		VerificationReady: true,
	})
}

// LockBillOrders 在分配流水编号前锁齐账单对应的经济订单闭包。
// 不预锁账单头，避免颠倒既定的订单→资金→账单顺序。
func (r *verificationRepo) LockBillOrders(ctx context.Context, org uuid.UUID, billIDs []uuid.UUID) error {
	if _, ok := transactionFromContext(ctx); !ok || org == uuid.Nil || len(billIDs) == 0 {
		return biz.ErrVerificationInvalid
	}
	client, err := r.data.client(ctx)
	if err != nil {
		return err
	}
	billIDs = uniqueSortedUUIDs(billIDs)
	count, err := client.FinanceBill.Query().Where(bill.OrganizationIDEQ(org), bill.IDIn(billIDs...)).Count(ctx)
	if err != nil {
		return err
	}
	if count != len(billIDs) {
		return biz.ErrVerificationMismatch
	}
	orders, err := financeSettlementOrderIDs(ctx, client, org, billIDs)
	if err != nil {
		return err
	}
	if err := lockFinanceEconomicOrders(ctx, client, orders); err != nil {
		return err
	}
	return validateFinanceEconomicOrderSet(ctx, client, org, billIDs, orders)
}

// LockCashflows 只能在共享事务中调用，按主键统一预锁多笔核销的全部既有资金。
func (r *verificationRepo) LockCashflows(ctx context.Context, org uuid.UUID, ids []uuid.UUID) error {
	if len(ids) == 0 {
		return nil
	}
	if _, ok := transactionFromContext(ctx); !ok {
		return biz.ErrVerificationInvalid
	}
	client, err := r.data.client(ctx)
	if err != nil {
		return err
	}
	set := make(map[uuid.UUID]struct{}, len(ids))
	for _, id := range ids {
		if id == uuid.Nil {
			return biz.ErrVerificationInvalid
		}
		set[id] = struct{}{}
	}
	ids = sortedFinanceUUIDs(set)
	items, err := client.FinanceCashflow.Query().Where(cash.OrganizationIDEQ(org), cash.IDIn(ids...)).Order(cash.ByID()).ForUpdate().All(ctx)
	if err != nil {
		return err
	}
	if len(items) != len(ids) {
		found := make(map[uuid.UUID]bool, len(items))
		for _, item := range items {
			found[item.ID] = true
		}
		for _, id := range ids {
			if !found[id] {
				return biz.ErrFinanceCashflowNotFound.WithMetadata(map[string]string{"cashflow_id": id.String()})
			}
		}
	}
	return nil
}

func (r *verificationRepo) LockNumberRules(ctx context.Context, org uuid.UUID, types ...biz.DocumentType) error {
	if _, ok := transactionFromContext(ctx); !ok {
		return biz.ErrVerificationInvalid
	}
	client, err := r.data.client(ctx)
	if err != nil {
		return err
	}
	return lockFinanceNumberRules(ctx, client, org, types)
}

func (r *verificationRepo) Create(ctx context.Context, org, actor uuid.UUID, v *biz.FinanceVerification, audit *biz.AuditEvent) (*biz.FinanceVerification, error) {
	var e error
	e = r.data.WithTx(ctx, func(tx *ent.Tx) error {
		cashSet, billSet := make(map[uuid.UUID]struct{}), make(map[uuid.UUID]struct{})
		for _, a := range v.Allocations {
			cashSet[a.CashflowID] = struct{}{}
			billSet[a.BillID] = struct{}{}
		}
		cashIDs := sortedFinanceUUIDs(cashSet)
		billIDs := sortedFinanceUUIDs(billSet)
		affectedOrderIDs, e := financeSettlementOrderIDs(ctx, tx.Client(), org, billIDs)
		if e != nil {
			return e
		}
		if e = lockOrdersForFinanceReversal(ctx, tx, affectedOrderIDs); e != nil {
			return e
		}
		if e = validateFinanceEconomicOrderSet(ctx, tx.Client(), org, billIDs, affectedOrderIDs); e != nil {
			return e
		}
		cashs, e := tx.FinanceCashflow.Query().Where(cash.IDIn(cashIDs...), cash.OrganizationIDEQ(org)).Order(cash.ByID()).ForUpdate().All(ctx)
		if e != nil {
			return e
		}
		bills, e := tx.FinanceBill.Query().Where(bill.IDIn(billIDs...), bill.OrganizationIDEQ(org)).Order(bill.ByID()).ForUpdate().All(ctx)
		if e != nil {
			return e
		}
		// 发票登记、撤销和免票变更同样先锁账单。锁内读取有效事实，不能信任候选快照。
		invoiceFacts, invoiced, e := loadFinanceBillFeeLockFacts(ctx, tx.Client(), billIDs)
		if e != nil {
			return e
		}
		cm := map[uuid.UUID]*ent.FinanceCashflow{}
		for _, x := range cashs {
			cm[x.ID] = x
		}
		bm := map[uuid.UUID]*ent.FinanceBill{}
		for _, x := range bills {
			bm[x.ID] = x
		}
		usedCash, usedBill := map[uuid.UUID]decimal.Decimal{}, map[uuid.UUID]decimal.Decimal{}
		usedCashBase, usedBillBase := map[uuid.UUID]decimal.Decimal{}, map[uuid.UUID]decimal.Decimal{}
		v.BaseAmount, v.BillBaseAmount, v.CashflowBaseAmount, v.ExchangeGainLoss = decimal.Zero, decimal.Zero, decimal.Zero, decimal.Zero
		existing, e := tx.FinanceVerificationAllocation.Query().Where(alloc.Or(alloc.CashflowIDIn(cashIDs...), alloc.BillIDIn(billIDs...))).All(ctx)
		if e != nil {
			return e
		}
		for _, x := range existing {
			z, parseErr := decimalOf(x.Amount)
			if parseErr != nil {
				return parseErr
			}
			cb, parseErr := decimalOf(x.CashflowBaseAmount)
			if parseErr != nil {
				return parseErr
			}
			bb, parseErr := decimalOf(x.BillBaseAmount)
			if parseErr != nil {
				return parseErr
			}
			usedCash[x.CashflowID] = usedCash[x.CashflowID].Add(z)
			usedBill[x.BillID] = usedBill[x.BillID].Add(z)
			usedCashBase[x.CashflowID] = usedCashBase[x.CashflowID].Add(cb)
			usedBillBase[x.BillID] = usedBillBase[x.BillID].Add(bb)
		}
		// 有效对冲分摊同样占用账单余额；普通资金核销只能处理抵销后的剩余余额。
		nettingExisting, e := tx.FinanceNettingAllocation.Query().Where(nettingallocent.BillIDIn(billIDs...)).All(ctx)
		if e != nil {
			return e
		}
		for _, x := range nettingExisting {
			z, parseErr := decimalOf(x.Amount)
			if parseErr != nil {
				return parseErr
			}
			bb, parseErr := decimalOf(x.BaseCurrencyAmount)
			if parseErr != nil {
				return parseErr
			}
			usedBill[x.BillID] = usedBill[x.BillID].Add(z)
			usedBillBase[x.BillID] = usedBillBase[x.BillID].Add(bb)
		}
		for i, x := range v.Allocations {
			c, b := cm[x.CashflowID], bm[x.BillID]
			if c == nil || b == nil {
				return biz.ErrVerificationBalance
			}
			billTotal, parseErr := decimalOf(b.TotalAmount)
			if parseErr != nil {
				return parseErr
			}
			exempt := false
			for _, fact := range invoiceFacts[b.ID] {
				exempt = exempt || fact == biz.FinanceBillFeeLockInvoiceExemption
			}
			_, invoiceProgress, _ := biz.ResolveFinanceBillProgress(billTotal, decimal.Zero, invoiced[b.ID].Round(8), exempt)
			if !biz.CanVerifyFinanceBillInvoiceProgress(invoiceProgress) {
				return biz.ErrVerificationInvoiceRequired
			}
			if c.Direction != cash.Direction(b.Direction) || c.SettlementPartyID != b.SettlementPartyID || c.Currency != b.Currency || c.BaseCurrency != b.BaseCurrency || c.BaseCurrency != v.BaseCurrency || biz.OrderFeeDirection(c.Direction) != v.Direction || c.Currency != v.Currency {
				return biz.ErrVerificationMismatch
			}
			if i == 0 {
				v.Direction = biz.OrderFeeDirection(c.Direction)
				v.SettlementPartyID = c.SettlementPartyID
				v.SettlementPartyName = c.SettlementPartyName
				v.Currency = c.Currency
			} else if v.Direction != biz.OrderFeeDirection(c.Direction) || v.SettlementPartyID != c.SettlementPartyID || v.Currency != c.Currency {
				return biz.ErrVerificationMismatch
			}
			ca, parseErr := decimalOf(c.Amount)
			if parseErr != nil {
				return parseErr
			}
			cashBaseTotal, parseErr := decimalOf(c.BaseAmount)
			if parseErr != nil {
				return parseErr
			}
			billBaseTotal, parseErr := decimalOf(b.BaseCurrencyAmount)
			if parseErr != nil {
				return parseErr
			}
			x.CashflowNo = c.FlowNo
			x.BillNo = b.BillNo
			x.BillBaseAmount, x.CashflowBaseAmount, x.ExchangeGainLoss, e = biz.CalculateVerificationAllocationAmountsWithUsage(
				v.Direction, x.Amount, billTotal, billBaseTotal, ca, cashBaseTotal, usedBill[b.ID], usedBillBase[b.ID], usedCash[c.ID], usedCashBase[c.ID],
			)
			if e != nil {
				return e
			}
			usedCash[c.ID] = usedCash[c.ID].Add(x.Amount)
			usedBill[b.ID] = usedBill[b.ID].Add(x.Amount)
			usedBillBase[b.ID] = usedBillBase[b.ID].Add(x.BillBaseAmount)
			usedCashBase[c.ID] = usedCashBase[c.ID].Add(x.CashflowBaseAmount)
			v.BillBaseAmount = v.BillBaseAmount.Add(x.BillBaseAmount)
			v.CashflowBaseAmount = v.CashflowBaseAmount.Add(x.CashflowBaseAmount)
			// 单头本位币金额严格等于行级流水本位币合计（B1：核销不再解析汇率）。
			v.BaseAmount = v.BaseAmount.Add(x.CashflowBaseAmount)
			v.ExchangeGainLoss = v.ExchangeGainLoss.Add(x.ExchangeGainLoss)
		}
		v.BaseAmount = v.BaseAmount.RoundBank(8)
		v.BillBaseAmount = v.BillBaseAmount.RoundBank(8)
		v.CashflowBaseAmount = v.CashflowBaseAmount.RoundBank(8)
		v.ExchangeGainLoss = v.ExchangeGainLoss.RoundBank(8)
		now := time.Now().UTC()
		rule, sequence, e := allocateNumberInTx(ctx, tx, org, biz.DocumentTypeWriteOff, now)
		if e != nil {
			return e
		}
		v.VerificationNo, e = biz.FormatAllocatedNumber(now, rule, sequence, "")
		if e != nil {
			return e
		}
		_, e = tx.FinanceVerification.Create().SetID(v.ID).SetOrganizationID(org).SetVerificationNo(v.VerificationNo).SetIdempotencyKey(v.IdempotencyKey).SetDirection(ver.Direction(v.Direction)).SetSettlementPartyID(v.SettlementPartyID).SetSettlementPartyName(v.SettlementPartyName).SetCurrency(v.Currency).SetAmount(v.Amount.StringFixed(8)).SetBaseCurrency(v.BaseCurrency).SetBaseAmount(v.BaseAmount.StringFixed(8)).SetBillBaseAmount(v.BillBaseAmount.StringFixed(8)).SetCashflowBaseAmount(v.CashflowBaseAmount.StringFixed(8)).SetExchangeGainLoss(v.ExchangeGainLoss.StringFixed(8)).SetVerificationDate(v.VerificationDate).SetNillableNote(v.Note).SetVersion(1).Save(ctx)
		if e != nil {
			return mapEntConstraint(e, "financeverification_org_idempotency", biz.ErrVerificationIdempotency)
		}
		builders := make([]*ent.FinanceVerificationAllocationCreate, 0, len(v.Allocations))
		for _, x := range v.Allocations {
			builders = append(builders, tx.FinanceVerificationAllocation.Create().SetID(x.ID).SetVerificationID(v.ID).SetCashflowID(x.CashflowID).SetBillID(x.BillID).SetCashflowNo(x.CashflowNo).SetBillNo(x.BillNo).SetAmount(x.Amount.StringFixed(8)).SetBillBaseAmount(x.BillBaseAmount.StringFixed(8)).SetCashflowBaseAmount(x.CashflowBaseAmount.StringFixed(8)).SetExchangeGainLoss(x.ExchangeGainLoss.StringFixed(8)))
		}
		if _, e = tx.FinanceVerificationAllocation.CreateBulk(builders...).Save(ctx); e != nil {
			return mapEntConstraint(e, "verification_allocation_pair_unique", biz.ErrVerificationInvalid)
		}
		if e = advanceSettlementBillVersions(ctx, tx.Client(), org, billIDs); e != nil {
			return e
		}
		if e = writeAudit(ctx, tx.AuditLog, audit); e != nil {
			return e
		}
		return nil
	})
	if e != nil {
		return nil, e
	}
	if _, transactional := transactionFromContext(ctx); transactional {
		return v, nil
	}
	return r.Get(ctx, org, v.ID)
}

func sortedFinanceUUIDs(values map[uuid.UUID]struct{}) []uuid.UUID {
	ids := make([]uuid.UUID, 0, len(values))
	for id := range values {
		ids = append(ids, id)
	}
	sort.Slice(ids, func(i, j int) bool { return ids[i].String() < ids[j].String() })
	return ids
}

func (r *verificationRepo) Delete(ctx context.Context, org, id, actor uuid.UUID, version uint64, audit *biz.AuditEvent) error {
	return r.data.WithTx(ctx, func(tx *ent.Tx) error {
		_, err := tx.FinanceVerification.Query().Where(ver.IDEQ(id), ver.OrganizationIDEQ(org)).Only(ctx)
		if err != nil {
			return mapEntError(err, biz.ErrVerificationNotFound, nil)
		}
		rows, err := tx.FinanceVerificationAllocation.Query().Where(alloc.VerificationIDEQ(id)).All(ctx)
		if err != nil {
			return err
		}
		billSet, cashSet := map[uuid.UUID]struct{}{}, map[uuid.UUID]struct{}{}
		for _, row := range rows {
			billSet[row.BillID] = struct{}{}
			cashSet[row.CashflowID] = struct{}{}
		}
		bills, cashflows := sortedFinanceUUIDs(billSet), sortedFinanceUUIDs(cashSet)
		orders, err := financeSettlementOrderIDs(ctx, tx.Client(), org, bills)
		if err != nil {
			return err
		}
		if err := lockOrdersForFinanceReversal(ctx, tx, orders); err != nil {
			return err
		}
		if err := validateFinanceEconomicOrderSet(ctx, tx.Client(), org, bills, orders); err != nil {
			return err
		}
		if _, err := tx.FinanceCashflow.Query().Where(cash.IDIn(cashflows...), cash.OrganizationIDEQ(org)).Order(cash.ByID()).ForUpdate().All(ctx); err != nil {
			return err
		}
		if _, err := tx.FinanceBill.Query().Where(bill.IDIn(bills...), bill.OrganizationIDEQ(org)).Order(bill.ByID()).ForUpdate().All(ctx); err != nil {
			return err
		}
		row, err := tx.FinanceVerification.Query().Where(ver.IDEQ(id), ver.OrganizationIDEQ(org)).ForUpdate().Only(ctx)
		if err != nil {
			return mapEntError(err, biz.ErrVerificationNotFound, nil)
		}
		if row.Version != version {
			return biz.ErrVerificationVersionConflict
		}
		heads, err := loadVerificationSettlementHeads(ctx, tx.Client(), bills, cashflows)
		if err != nil {
			return err
		}
		if blockers := heads.blockers(bills, cashflows, biz.FinanceSettlementEvent{SourceType: "VERIFICATION", SourceID: id, EffectiveAt: row.CreatedAt}); len(blockers) > 0 {
			return kratoserrors.Conflict(biz.ErrVerificationDeleteBlocked.Reason, financeSettlementDeletionReason(blockers))
		}
		deleted, err := tx.FinanceVerificationAllocation.Delete().Where(alloc.VerificationIDEQ(id)).Exec(ctx)
		if err != nil {
			return err
		}
		if deleted != len(rows) {
			return biz.ErrVerificationVersionConflict
		}
		if err := tx.FinanceVerification.DeleteOneID(id).Exec(ctx); err != nil {
			return err
		}
		if err := advanceSettlementBillVersions(ctx, tx.Client(), org, bills); err != nil {
			return err
		}
		billNos, cashNos := []string{}, []string{}
		for _, allocation := range rows {
			billNos = append(billNos, allocation.BillNo)
			cashNos = append(cashNos, allocation.CashflowNo)
		}
		audit.OrganizationID, audit.UserID = &org, &actor
		audit.ResourceType, audit.ResourceID = "finance_verification", id.String()
		audit.Details = map[string]string{"verification_no": row.VerificationNo, "direction": string(row.Direction), "settlement_party": row.SettlementPartyName, "currency": row.Currency, "amount": row.Amount, "bill_nos": strings.Join(billNos, ","), "cashflow_nos": strings.Join(cashNos, ",")}
		return writeAudit(ctx, tx.AuditLog, audit)
	})
}

func enrichVerificationDeleteCapabilities(ctx context.Context, client *ent.Client, items []*biz.FinanceVerification) error {
	var billIDs, cashflowIDs []uuid.UUID
	for _, item := range items {
		for _, row := range item.Allocations {
			billIDs = append(billIDs, row.BillID)
			cashflowIDs = append(cashflowIDs, row.CashflowID)
		}
	}
	heads, err := loadVerificationSettlementHeads(ctx, client, uniqueSortedUUIDs(billIDs), uniqueSortedUUIDs(cashflowIDs))
	if err != nil {
		return err
	}
	for _, item := range items {
		bills := make([]uuid.UUID, 0, len(item.Allocations))
		cashflows := make([]uuid.UUID, 0, len(item.Allocations))
		for _, row := range item.Allocations {
			bills = append(bills, row.BillID)
			cashflows = append(cashflows, row.CashflowID)
		}
		blockers := heads.blockers(bills, cashflows, biz.FinanceSettlementEvent{SourceType: "VERIFICATION", SourceID: item.ID, EffectiveAt: item.CreatedAt})
		item.CanDelete = len(blockers) == 0
		item.DeleteBlockedReason = limitedFinanceReason(financeSettlementDeletionReason(blockers))
	}
	return nil
}

func limitedFinanceReason(value string) string {
	if utf8.RuneCountInString(value) <= 500 {
		return value
	}
	runes := []rune(value)
	return string(runes[:500])
}
func verificationToBiz(x *ent.FinanceVerification) (*biz.FinanceVerification, error) {
	amount, e := decimalOf(x.Amount)
	if e != nil {
		return nil, e
	}
	baseAmount, e := decimalOf(x.BaseAmount)
	if e != nil {
		return nil, e
	}
	billBaseAmount, e := decimalOf(x.BillBaseAmount)
	if e != nil {
		return nil, e
	}
	cashflowBaseAmount, e := decimalOf(x.CashflowBaseAmount)
	if e != nil {
		return nil, e
	}
	exchangeGainLoss, e := decimalOf(x.ExchangeGainLoss)
	if e != nil {
		return nil, e
	}
	v := &biz.FinanceVerification{ID: x.ID, OrganizationID: x.OrganizationID, VerificationNo: x.VerificationNo, IdempotencyKey: x.IdempotencyKey, Direction: biz.OrderFeeDirection(x.Direction), SettlementPartyID: x.SettlementPartyID, SettlementPartyName: x.SettlementPartyName, Currency: x.Currency, Amount: amount, BaseCurrency: x.BaseCurrency, BaseAmount: baseAmount, BillBaseAmount: billBaseAmount, CashflowBaseAmount: cashflowBaseAmount, ExchangeGainLoss: exchangeGainLoss, VerificationDate: x.VerificationDate, Note: x.Note, Version: x.Version, CreatedAt: x.CreatedAt, UpdatedAt: x.UpdatedAt, Allocations: make([]*biz.VerificationAllocation, 0, len(x.Edges.Allocations))}
	if organization, edgeErr := x.Edges.OrganizationOrErr(); edgeErr == nil {
		v.OrganizationName = organization.Name
	}
	for _, a := range x.Edges.Allocations {
		z, e := decimalOf(a.Amount)
		if e != nil {
			return nil, e
		}
		billBase, e := decimalOf(a.BillBaseAmount)
		if e != nil {
			return nil, e
		}
		cashBase, e := decimalOf(a.CashflowBaseAmount)
		if e != nil {
			return nil, e
		}
		gainLoss, e := decimalOf(a.ExchangeGainLoss)
		if e != nil {
			return nil, e
		}
		v.Allocations = append(v.Allocations, &biz.VerificationAllocation{ID: a.ID, VerificationID: a.VerificationID, CashflowID: a.CashflowID, BillID: a.BillID, CashflowNo: a.CashflowNo, BillNo: a.BillNo, Amount: z, BillBaseAmount: billBase, CashflowBaseAmount: cashBase, ExchangeGainLoss: gainLoss})
	}
	return v, nil
}

var _ biz.VerificationRepo = (*verificationRepo)(nil)
