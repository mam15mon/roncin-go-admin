package data

import (
	"context"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/financebill"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/financebillline"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/financeinvoice"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/financeinvoicebill"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/financeinvoiceexemption"

	"github.com/roncin/roncin-go-admin/server/internal/data/ent/predicate"
)

// feeHasActiveBillLine 判断费用当前是否已被有效账单行（active = true）占用。
// 改航期自动刷新汇率时，只要费用仍在有效账单上即保持冻结，保证费用与账单本位币口径一致；
// 删账单或从账单移出费用释放占用后，再按需补刷至订单当前取汇率日。
func feeHasActiveBillLine(ctx context.Context, client *ent.Client, feeID uuid.UUID) (bool, error) {
	return client.FinanceBillLine.Query().
		Where(financebillline.OrderFeeIDEQ(feeID), effectiveBillLinePredicate()).
		Exist(ctx)
}

// feeHasProtectedFinanceFact 判断费用是否受后续财务事实保护。
// 判定是账单级的：费用所在有效账单（活动账单行）上只要存在下列任一有效事实即受保护，
// 不要求事实逐行落到该费用上：
//
//   - 发票：活动开票关联且发票状态为 ISSUED（CANCELLED、RED_FLUSHED 不算）；
//
//   - 核销、对冲：存在即生效并保护对应账单。
//
//   - 免票：存在未撤销的无需发票决定。
//
// 调用方须已按固定顺序锁住关联订单。建账、开票、核销与对冲写入也锁关联订单。
// 必须通过 Data.client(ctx) 或事务内 client 传入，禁止直连连接池。
func feeHasProtectedFinanceFact(ctx context.Context, client *ent.Client, feeID uuid.UUID) (bool, error) {
	return client.FinanceBill.Query().
		Where(
			financebill.HasLinesWith(
				financebillline.OrderFeeIDEQ(feeID),
				financebillline.ActiveEQ(true),
			),
			protectedFinanceFactPredicate(),
		).
		Exist(ctx)
}

// billHasProtectedFinanceFact 判断指定账单自身是否存在受保护财务事实，口径与
// feeHasProtectedFinanceFact 相同（同一谓词，费用侧只多一步「费用 → 有效账单」）。
// 调用方须已按「订单 → 账单」锁序持有账单行锁。
func billHasProtectedFinanceFact(ctx context.Context, client *ent.Client, billID uuid.UUID) (bool, error) {
	return client.FinanceBill.Query().
		Where(financebill.IDEQ(billID), protectedFinanceFactPredicate()).
		Exist(ctx)
}

// HasProtectedFinanceFact 供账单更新用例在共享事务内读取受保护事实。
func (r *financeBillRepo) HasProtectedFinanceFact(ctx context.Context, billID uuid.UUID) (bool, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return false, err
	}
	return billHasProtectedFinanceFact(ctx, client, billID)
}

// protectedFinanceFactPredicate 是账单级「受保护财务事实」谓词，见 feeHasProtectedFinanceFact。
func protectedFinanceFactPredicate() predicate.FinanceBill {
	return financebill.Or(
		financebill.HasInvoiceExemptionsWith(financeinvoiceexemption.RevokedAtIsNil()),
		financebill.HasInvoiceLinksWith(
			financeinvoicebill.ActiveEQ(true),
			financeinvoicebill.HasInvoiceWith(financeinvoice.StatusEQ(financeinvoice.StatusISSUED)),
		),
		financebill.HasVerificationAllocations(),
		financebill.HasNettingAllocations(),
	)
}

// billFeeLockFacts 返回单张账单阻止增删费用的有效财务事实，口径见 loadFinanceBillFeeLockFacts。
// 写路径调用方须已按「订单 → 账单」锁序持有账单行锁，锁内读取即为最新事实。
func billFeeLockFacts(ctx context.Context, client *ent.Client, billID uuid.UUID) ([]biz.FinanceBillFeeLockFact, error) {
	facts, _, err := loadFinanceBillFeeLockFacts(ctx, client, []uuid.UUID{billID})
	if err != nil {
		return nil, err
	}
	return facts[billID], nil
}

// loadFinanceBillFeeLockFacts 批量读取账单的费用锁定事实与有效发票登记额。
// 查询与 protectedFinanceFactPredicate 同源，事实按 biz.FinanceBillFeeLockFactOrder 排序。
func loadFinanceBillFeeLockFacts(ctx context.Context, client *ent.Client, billIDs []uuid.UUID) (map[uuid.UUID][]biz.FinanceBillFeeLockFact, map[uuid.UUID]decimal.Decimal, error) {
	facts := make(map[uuid.UUID][]biz.FinanceBillFeeLockFact, len(billIDs))
	invoiced := make(map[uuid.UUID]decimal.Decimal, len(billIDs))
	if len(billIDs) == 0 {
		return facts, invoiced, nil
	}
	present := make(map[uuid.UUID]map[biz.FinanceBillFeeLockFact]bool, len(billIDs))
	mark := func(billID uuid.UUID, fact biz.FinanceBillFeeLockFact) {
		if present[billID] == nil {
			present[billID] = make(map[biz.FinanceBillFeeLockFact]bool, 1)
		}
		present[billID][fact] = true
	}
	links, err := client.FinanceInvoiceBill.Query().
		Where(
			financeinvoicebill.BillIDIn(billIDs...),
			financeinvoicebill.ActiveEQ(true),
			financeinvoicebill.HasInvoiceWith(financeinvoice.StatusEQ(financeinvoice.StatusISSUED)),
		).
		Select(financeinvoicebill.FieldBillID, financeinvoicebill.FieldAmount).
		All(ctx)
	if err != nil {
		return nil, nil, err
	}
	for _, link := range links {
		amount, parseErr := decimalOf(link.Amount)
		if parseErr != nil {
			return nil, nil, parseErr
		}
		invoiced[link.BillID] = invoiced[link.BillID].Add(amount)
		mark(link.BillID, biz.FinanceBillFeeLockInvoice)
	}
	factQueries := []struct {
		fact      biz.FinanceBillFeeLockFact
		predicate predicate.FinanceBill
	}{
		{biz.FinanceBillFeeLockInvoiceExemption, financebill.HasInvoiceExemptionsWith(financeinvoiceexemption.RevokedAtIsNil())},
		{biz.FinanceBillFeeLockVerification, financebill.HasVerificationAllocations()},
		{biz.FinanceBillFeeLockNetting, financebill.HasNettingAllocations()},
	}
	for _, item := range factQueries {
		ids, queryErr := client.FinanceBill.Query().Where(financebill.IDIn(billIDs...), item.predicate).IDs(ctx)
		if queryErr != nil {
			return nil, nil, queryErr
		}
		for _, id := range ids {
			mark(id, item.fact)
		}
	}
	for billID, set := range present {
		ordered := make([]biz.FinanceBillFeeLockFact, 0, len(set))
		for _, fact := range biz.FinanceBillFeeLockFactOrder {
			if set[fact] {
				ordered = append(ordered, fact)
			}
		}
		facts[billID] = ordered
	}
	return facts, invoiced, nil
}
