package data

import (
	"context"
	"github.com/go-kratos/kratos/v3/errors"
	"github.com/roncin/roncin-go-admin/server/internal/access"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	financebillent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financebill"
	financebilllineent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financebillline"
	financeinvoicebillent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeinvoicebill"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/financeinvoiceexemption"
	financeinvoicefeeallocationent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeinvoicefeeallocation"
	financenettingent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financenetting"
	financenettingallocationent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financenettingallocation"
	verificationallocationent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeverificationallocation"
	orderent "github.com/roncin/roncin-go-admin/server/internal/data/ent/order"
	orderfeeent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfee"
	partneraccountent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partneraccount"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/predicate"
)

func (r *financeBillRepo) Create(ctx context.Context, bill *biz.FinanceBill, audit *biz.AuditEvent) (*biz.FinanceBill, error) {
	if err := r.data.WithTx(ctx, func(tx *ent.Tx) error {
		feeIDs := make([]uuid.UUID, 0, len(bill.Lines))
		expected := make(map[uuid.UUID]*biz.FinanceBillLine, len(bill.Lines))
		for _, line := range bill.Lines {
			feeIDs = append(feeIDs, line.OrderFeeID)
			expected[line.OrderFeeID] = line
		}
		if err := lockBillFeeOrders(ctx, tx.Client(), []uuid.UUID{bill.OrganizationID}, feeIDs, true); err != nil {
			return err
		}
		fees, err := tx.OrderFee.Query().Where(orderfeeent.IDIn(feeIDs...), orderfeeent.HasOrderWith(orderent.OrganizationIDEQ(bill.OrganizationID))).Order(orderfeeent.ByID()).ForUpdate().All(ctx)
		if err != nil {
			return err
		}
		if len(fees) != len(feeIDs) {
			return biz.ErrFinanceBillFeeInvalid
		}
		for _, fee := range fees {
			line := expected[fee.ID]
			if line == nil || line.OrderID != fee.OrderID || line.Currency != bill.Currency || line.BaseCurrency != bill.BaseCurrency || !line.ExchangeRate.Equal(bill.ExchangeRate) || fee.EconomicEffect != orderfeeent.EconomicEffectINCREASE || entFeeSettlementDirection(fee) != bill.Direction || entFeeBillPurpose(fee) != bill.Purpose || !fee.AccountingRequired || fee.SupersededByRequestID != nil || fee.SettlementPartyID != bill.SettlementPartyID || fee.Currency != bill.Currency || fee.BaseCurrency != bill.BaseCurrency || fee.TotalAmount != line.TotalAmount.StringFixed(8) || fee.NetAmount != line.NetAmount.StringFixed(8) || fee.TaxAmount != line.TaxAmount.StringFixed(8) || !financeDecimalStringEqual(fee.TaxRate, line.TaxRate, 4) {
				return biz.ErrFinanceBillFeeInvalid
			}
		}
		// 关联资格在插入账单行前锁内复核（费用行已 ForUpdate）：存在有效账单关联
		// （活动账单行，含草稿账单）即视为已建账。
		occupied, err := tx.FinanceBillLine.Query().Where(financebilllineent.OrderFeeIDIn(feeIDs...), effectiveBillLinePredicate()).Exist(ctx)
		if err != nil {
			return err
		}
		if occupied {
			return biz.ErrFinanceBillFeeInvalid
		}
		if err = hydrateFinanceBillSettlementAccount(ctx, tx, bill); err != nil {
			return err
		}
		if bill.ConfirmedBy == nil || *bill.ConfirmedBy == uuid.Nil {
			return biz.ErrFinanceBillInvalidArgument
		}
		now := time.Now().UTC()
		billRule, billSequence, err := allocateNumberInTx(ctx, tx, bill.OrganizationID, biz.DocumentTypeBill, now)
		if err != nil {
			return err
		}
		bill.BillNo, err = biz.FormatAllocatedNumber(now, billRule, billSequence, "")
		if err != nil {
			return err
		}
		_, err = tx.FinanceBill.Create().
			SetID(bill.ID).SetOrganizationID(bill.OrganizationID).SetBillNo(bill.BillNo).SetIdempotencyKey(bill.IdempotencyKey).
			SetPurpose(financebillent.Purpose(bill.Purpose)).SetDirection(financebillent.Direction(bill.Direction)).
			// 账单免人工确认：创建即为已确认，创建人即确认人。
			SetStatus(financebillent.StatusCONFIRMED).SetConfirmedAt(now).SetConfirmedBy(*bill.ConfirmedBy).
			SetNillableBatchID(bill.BatchID).
			SetSettlementPartyID(bill.SettlementPartyID).SetSettlementPartyName(bill.SettlementPartyName).
			SetSettlementAccountID(bill.SettlementAccountID).SetSettlementAccountName(bill.SettlementAccountName).SetSettlementAccountHolder(bill.SettlementAccountHolder).SetSettlementBankName(bill.SettlementBankName).SetSettlementBankAccount(bill.SettlementBankAccount).SetSettlementAccountCurrency(bill.SettlementAccountCurrency).SetSettlementSwiftCode(bill.SettlementSwiftCode).SetNillableEstimatedInvoiceCurrency(bill.EstimatedInvoiceCurrency).SetNillableEstimatedInvoiceRate(financeDecimalString(bill.EstimatedInvoiceRate, 8)).SetNillableEstimatedInvoiceAmount(financeDecimalString(bill.EstimatedInvoiceAmount, 8)).
			SetCurrency(bill.Currency).SetBaseCurrency(bill.BaseCurrency).SetExchangeRate(bill.ExchangeRate.StringFixed(8)).SetExchangeRateSource(financebillent.ExchangeRateSource(bill.ExchangeRateSource)).SetExchangeRateDate(bill.ExchangeRateDate).SetNillableExchangeRateSettingID(bill.ExchangeRateSettingID).
			SetTotalAmount(bill.TotalAmount.StringFixed(8)).SetNetAmount(bill.NetAmount.StringFixed(8)).SetTaxAmount(bill.TaxAmount.StringFixed(8)).SetBaseCurrencyAmount(bill.BaseCurrencyAmount.StringFixed(8)).
			SetFeeCount(bill.FeeCount).SetBillDate(bill.BillDate).SetNillableStatementTitle(bill.StatementTitle).SetNillablePaymentTermsDays(bill.PaymentTermsDays).SetNillableDueDate(bill.DueDate).SetNillableNote(bill.Note).SetVersion(1).Save(ctx)
		if err != nil {
			return mapEntConstraint(err, "financebill_organization_id_idempotency_key", biz.ErrFinanceBillIdempotencyConflict)
		}
		builders := make([]*ent.FinanceBillLineCreate, 0, len(bill.Lines))
		for _, line := range bill.Lines {
			builders = append(builders, tx.FinanceBillLine.Create().
				SetID(line.ID).SetBillID(bill.ID).SetOrderFeeID(line.OrderFeeID).SetOrderID(line.OrderID).
				SetOrderNo(line.OrderNo).SetFeeCode(line.FeeCode).SetFeeName(line.FeeName).SetQuantity(line.Quantity.StringFixed(4)).SetUnitPrice(line.UnitPrice.StringFixed(4)).
				SetTotalAmount(line.TotalAmount.StringFixed(8)).SetNetAmount(line.NetAmount.StringFixed(8)).SetTaxAmount(line.TaxAmount.StringFixed(8)).SetNillableTaxRate(financeDecimalString(line.TaxRate, 4)).SetCurrency(line.Currency).
				SetExchangeRate(line.ExchangeRate.StringFixed(8)).SetBaseCurrency(line.BaseCurrency).SetBaseCurrencyAmount(line.BaseCurrencyAmount.StringFixed(8)).
				SetActive(true))
		}
		if _, err = tx.FinanceBillLine.CreateBulk(builders...).Save(ctx); err != nil {
			return mapEntError(err, nil, biz.ErrFinanceBillFeeInvalid)
		}
		// 费用行已在锁内通过关联资格复核，直接递增版本；受影响行数校验保留。
		affected, err := tx.OrderFee.Update().Where(orderfeeent.IDIn(feeIDs...)).AddVersion(1).Save(ctx)
		if err != nil {
			return err
		}
		if affected != len(feeIDs) {
			return biz.ErrFinanceBillFeeInvalid
		}
		if err := reconcileBillEconomics(ctx, tx.Client(), bill.OrganizationID, billEconomicOrderIDs(bill.Lines), billEconomicActor(audit), biz.CommissionEconomicTrigger{Kind: "BILL_CREATE", ID: bill.ID, Version: 1}); err != nil {
			return err
		}
		return writeAudit(ctx, tx.AuditLog, audit)
	}); err != nil {
		return nil, err
	}
	if _, transactional := transactionFromContext(ctx); transactional {
		return bill, nil
	}
	return r.Get(ctx, []uuid.UUID{bill.OrganizationID}, bill.ID)
}

func (r *financeBillRepo) Update(ctx context.Context, organizationIDs []uuid.UUID, input biz.UpdateFinanceBillInput, audit *biz.AuditEvent) (*biz.FinanceBill, error) {
	if err := r.data.WithTx(ctx, func(tx *ent.Tx) error {
		if err := lockExistingBillOrders(ctx, tx.Client(), organizationIDs, []uuid.UUID{input.ID}); err != nil {
			return err
		}
		item, err := tx.FinanceBill.Query().Where(financebillent.IDEQ(input.ID), financeBillOrganizationScopePredicate(organizationIDs)).ForUpdate().Only(ctx)
		if err != nil {
			return mapEntError(err, biz.ErrFinanceBillNotFound, nil)
		}
		protected, err := tx.OrderFee.Query().Where(orderfeeent.SupersededByRequestIDNotNil(), orderfeeent.HasFinanceBillLinesWith(financebilllineent.BillIDEQ(input.ID), financebilllineent.ActiveEQ(true))).Exist(ctx)
		if err != nil {
			return err
		}
		if protected {
			return biz.ErrFeeCorrectionProtected
		}
		if item.Version != input.ExpectedVersion {
			return biz.ErrFinanceBillVersionConflict
		}
		if item.Status != financebillent.StatusCONFIRMED {
			return biz.ErrFinanceBillInvalidTransition
		}
		// 锁内复核受保护事实：用例按快照决定是否重算，仓储以锁内最新事实兜底。
		financeProtected, err := billHasProtectedFinanceFact(ctx, tx.Client(), input.ID)
		if err != nil {
			return err
		}
		if financeProtected != input.Protected {
			if financeProtected {
				return biz.ErrFinanceBillProtectedFields
			}
			return biz.ErrFinanceBillVersionConflict
		}
		if input.Protected {
			return updateProtectedFinanceBill(ctx, tx, item, input, audit)
		}
		candidate := &biz.FinanceBill{OrganizationID: item.OrganizationID, SettlementPartyID: item.SettlementPartyID, Direction: biz.OrderFeeDirection(item.Direction), Currency: item.Currency, SettlementAccountID: input.SettlementAccountID}
		if err = hydrateFinanceBillSettlementAccount(ctx, tx, candidate); err != nil {
			return err
		}
		update := tx.FinanceBill.UpdateOneID(input.ID).SetBillDate(input.BillDate).SetSettlementAccountID(input.SettlementAccountID).SetSettlementAccountName(candidate.SettlementAccountName).SetSettlementAccountHolder(candidate.SettlementAccountHolder).SetSettlementBankName(candidate.SettlementBankName).SetSettlementBankAccount(candidate.SettlementBankAccount).SetSettlementAccountCurrency(candidate.SettlementAccountCurrency).SetSettlementSwiftCode(candidate.SettlementSwiftCode).SetExchangeRate(input.ExchangeRate.StringFixed(8)).SetExchangeRateSource(financebillent.ExchangeRateSource(input.ExchangeRateSource)).SetExchangeRateDate(input.ExchangeRateDate).SetTotalAmount(input.TotalAmount.StringFixed(8)).SetNetAmount(input.NetAmount.StringFixed(8)).SetTaxAmount(input.TaxAmount.StringFixed(8)).SetBaseCurrencyAmount(input.BaseCurrencyAmount.StringFixed(8)).SetVersion(item.Version + 1)
		if input.ExchangeRateSettingID == nil {
			update.ClearExchangeRateSettingID()
		} else {
			update.SetExchangeRateSettingID(*input.ExchangeRateSettingID)
		}
		if input.DueDate == nil {
			update.ClearDueDate()
		} else {
			update.SetDueDate(*input.DueDate)
		}
		if input.Note == nil {
			update.ClearNote()
		} else {
			update.SetNote(*input.Note)
		}
		if input.StatementTitle == nil {
			update.ClearStatementTitle()
		} else {
			update.SetStatementTitle(*input.StatementTitle)
		}
		if input.PaymentTermsDays == nil {
			update.ClearPaymentTermsDays()
		} else {
			update.SetPaymentTermsDays(*input.PaymentTermsDays)
		}
		if input.EstimatedInvoiceCurrency == nil || input.EstimatedInvoiceRate == nil || input.EstimatedInvoiceAmount == nil {
			update.ClearEstimatedInvoiceCurrency().ClearEstimatedInvoiceRate().ClearEstimatedInvoiceAmount()
		} else {
			update.SetEstimatedInvoiceCurrency(*input.EstimatedInvoiceCurrency).SetEstimatedInvoiceRate(input.EstimatedInvoiceRate.StringFixed(8)).SetEstimatedInvoiceAmount(input.EstimatedInvoiceAmount.StringFixed(8))
		}
		if _, err = update.Save(ctx); err != nil {
			return err
		}
		lockedLines, err := tx.FinanceBillLine.Query().Where(financebilllineent.BillIDEQ(input.ID), financebilllineent.ActiveEQ(true)).Order(financebilllineent.ByID()).ForUpdate().All(ctx)
		if err != nil {
			return err
		}
		if len(lockedLines) != len(input.Lines) {
			return biz.ErrFinanceBillBatchMismatch
		}
		byID := make(map[uuid.UUID]*biz.FinanceBillLine, len(input.Lines))
		for _, line := range input.Lines {
			byID[line.ID] = line
		}
		for _, stored := range lockedLines {
			line := byID[stored.ID]
			if line == nil || line.OrderFeeID != stored.OrderFeeID {
				return biz.ErrFinanceBillBatchMismatch
			}
			lineUpdate := tx.FinanceBillLine.UpdateOneID(stored.ID).
				SetUnitPrice(line.UnitPrice.StringFixed(4)).SetTotalAmount(line.TotalAmount.StringFixed(8)).SetNetAmount(line.NetAmount.StringFixed(8)).SetTaxAmount(line.TaxAmount.StringFixed(8)).SetCurrency(line.Currency).
				SetExchangeRate(line.ExchangeRate.StringFixed(8)).SetBaseCurrencyAmount(line.BaseCurrencyAmount.StringFixed(8))
			if _, err = lineUpdate.Save(ctx); err != nil {
				return err
			}
		}
		orderIDs := make([]uuid.UUID, 0, len(lockedLines))
		for _, line := range lockedLines {
			orderIDs = append(orderIDs, line.OrderID)
		}
		if err := reconcileBillEconomics(ctx, tx.Client(), item.OrganizationID, orderIDs, billEconomicActor(audit), biz.CommissionEconomicTrigger{Kind: "BILL_UPDATE", ID: item.ID, Version: item.Version + 1}); err != nil {
			return err
		}
		return writeAudit(ctx, tx.AuditLog, audit)
	}); err != nil {
		return nil, err
	}
	return r.Get(ctx, organizationIDs, input.ID)
}

// updateProtectedFinanceBill 只写回备注、对账标题与到期日；金额、汇率、账户和账单行保持不变，
// 因此无需提成经济重算。调用方已持有订单与账单行锁并复核受保护事实。
func updateProtectedFinanceBill(ctx context.Context, tx *ent.Tx, item *ent.FinanceBill, input biz.UpdateFinanceBillInput, audit *biz.AuditEvent) error {
	if item.BillDate != input.BillDate || item.SettlementAccountID != input.SettlementAccountID || !sameOptionalInt(input.PaymentTermsDays, item.PaymentTermsDays) {
		return biz.ErrFinanceBillProtectedFields
	}
	update := tx.FinanceBill.UpdateOneID(item.ID).SetVersion(item.Version + 1)
	if input.DueDate == nil {
		update.ClearDueDate()
	} else {
		update.SetDueDate(*input.DueDate)
	}
	if input.Note == nil {
		update.ClearNote()
	} else {
		update.SetNote(*input.Note)
	}
	if input.StatementTitle == nil {
		update.ClearStatementTitle()
	} else {
		update.SetStatementTitle(*input.StatementTitle)
	}
	if _, err := update.Save(ctx); err != nil {
		return err
	}
	return writeAudit(ctx, tx.AuditLog, audit)
}

func sameOptionalInt(left, right *int) bool {
	if left == nil || right == nil {
		return left == nil && right == nil
	}
	return *left == *right
}

// Delete 物理删除账单：锁序与前置条件沿用整账释放口径，释放全部费用后按外键顺序删除
// 指向该账单的已失效发票、免票、核销、对冲关联，以及全部账单行与账单本身。
func (r *financeBillRepo) Delete(ctx context.Context, organizationIDs []uuid.UUID, id, actorID uuid.UUID, expectedVersion uint64, audit *biz.AuditEvent) (int, error) {
	released := 0
	if err := r.data.WithTx(ctx, func(tx *ent.Tx) error {
		client := tx.Client()
		if err := lockExistingBillOrders(ctx, client, organizationIDs, []uuid.UUID{id}); err != nil {
			return err
		}
		item, err := tx.FinanceBill.Query().Where(financebillent.IDEQ(id), financeBillOrganizationScopePredicate(organizationIDs)).ForUpdate().Only(ctx)
		if err != nil {
			return mapEntError(err, biz.ErrFinanceBillNotFound, nil)
		}
		if item.Version != expectedVersion {
			return biz.ErrFinanceBillVersionConflict
		}
		if err := billDeletionDependencies(ctx, client, item); err != nil {
			return err
		}
		lines, err := tx.FinanceBillLine.Query().Where(financebilllineent.BillIDEQ(id)).Order(financebilllineent.ByID()).ForUpdate().All(ctx)
		if err != nil {
			return err
		}
		lineIDs := make([]uuid.UUID, 0, len(lines))
		feeIDs := make([]uuid.UUID, 0, len(lines))
		orderIDs := make([]uuid.UUID, 0, len(lines))
		for _, line := range lines {
			lineIDs = append(lineIDs, line.ID)
			if line.Active {
				feeIDs = append(feeIDs, line.OrderFeeID)
				orderIDs = append(orderIDs, line.OrderID)
			}
		}
		if len(feeIDs) == 0 {
			return biz.ErrFinanceBillInvalidTransition
		}
		sort.Slice(feeIDs, func(i, j int) bool { return feeIDs[i].String() < feeIDs[j].String() })
		fees, err := tx.OrderFee.Query().Where(orderfeeent.IDIn(feeIDs...)).Order(orderfeeent.ByID()).ForUpdate().All(ctx)
		if err != nil {
			return err
		}
		if len(fees) != len(feeIDs) {
			return biz.ErrFinanceBillFeeInvalid
		}
		for _, fee := range fees {
			if fee.SupersededByRequestID != nil {
				return biz.ErrFeeCorrectionProtected
			}
		}
		// 释放占用：费用行已锁定，版本递增让打开中的费用表单感知外部变动。
		affected, err := tx.OrderFee.Update().Where(orderfeeent.IDIn(feeIDs...)).AddVersion(1).Save(ctx)
		if err != nil {
			return err
		}
		if affected != len(feeIDs) {
			return biz.ErrFinanceBillFeeInvalid
		}
		if err := deleteFinanceBillRows(ctx, client, id, lineIDs); err != nil {
			return err
		}
		if err := reconcileBillEconomics(ctx, client, item.OrganizationID, orderIDs, actorID, biz.CommissionEconomicTrigger{Kind: "BILL_DELETE", ID: item.ID, Version: item.Version + 1}); err != nil {
			return err
		}
		released = len(feeIDs)
		return writeAudit(ctx, tx.AuditLog, audit)
	}); err != nil {
		return 0, err
	}
	return released, nil
}

// deleteFinanceBillRows 按外键顺序删除账单及其全部关联行。调用方已在锁内确认不存在有效
// 发票、免票、核销或对冲；各删除仍以失效条件限定并核对行数，任何残留有效关联都整体回滚。
func deleteFinanceBillRows(ctx context.Context, client *ent.Client, billID uuid.UUID, lineIDs []uuid.UUID) error {
	invoiceLinks, err := client.FinanceInvoiceBill.Query().Where(financeinvoicebillent.BillIDEQ(billID)).All(ctx)
	if err != nil {
		return err
	}
	invoiceLinkIDs := make([]uuid.UUID, 0, len(invoiceLinks))
	for _, link := range invoiceLinks {
		if link.Active {
			return biz.ErrFinanceBillVersionConflict
		}
		invoiceLinkIDs = append(invoiceLinkIDs, link.ID)
	}
	if _, err := client.FinanceInvoiceFeeAllocation.Delete().Where(financeinvoicefeeallocationent.Or(
		financeinvoicefeeallocationent.BillLineIDIn(lineIDs...),
		financeinvoicefeeallocationent.InvoiceBillIDIn(invoiceLinkIDs...),
	)).Exec(ctx); err != nil {
		return err
	}
	if _, err := client.FinanceInvoiceBill.Delete().Where(financeinvoicebillent.IDIn(invoiceLinkIDs...)).Exec(ctx); err != nil {
		return err
	}
	if err := deleteInactiveBillRows(ctx,
		func() (int, error) {
			return client.FinanceInvoiceExemption.Query().Where(financeinvoiceexemption.BillIDEQ(billID)).Count(ctx)
		},
		func() (int, error) {
			return client.FinanceInvoiceExemption.Delete().Where(financeinvoiceexemption.BillIDEQ(billID), financeinvoiceexemption.RevokedAtNotNil()).Exec(ctx)
		},
	); err != nil {
		return err
	}
	if err := deleteInactiveBillRows(ctx,
		func() (int, error) {
			return client.FinanceVerificationAllocation.Query().Where(verificationallocationent.BillIDEQ(billID)).Count(ctx)
		},
		func() (int, error) {
			return client.FinanceVerificationAllocation.Delete().Where(verificationallocationent.BillIDEQ(billID), verificationallocationent.ActiveEQ(false)).Exec(ctx)
		},
	); err != nil {
		return err
	}
	if err := deleteInactiveBillRows(ctx,
		func() (int, error) {
			return client.FinanceNettingAllocation.Query().Where(financenettingallocationent.BillIDEQ(billID)).Count(ctx)
		},
		func() (int, error) {
			return client.FinanceNettingAllocation.Delete().Where(financenettingallocationent.BillIDEQ(billID), financenettingallocationent.ActiveEQ(false), financenettingallocationent.HasNettingWith(financenettingent.StatusNEQ(financenettingent.StatusDRAFT))).Exec(ctx)
		},
	); err != nil {
		return err
	}
	if _, err := client.FinanceBillLine.Delete().Where(financebilllineent.BillIDEQ(billID)).Exec(ctx); err != nil {
		return err
	}
	return client.FinanceBill.DeleteOneID(billID).Exec(ctx)
}

// deleteInactiveBillRows 先统计全部关联行再按失效条件删除，二者不一致说明仍有有效关联。
func deleteInactiveBillRows(_ context.Context, count func() (int, error), remove func() (int, error)) error {
	total, err := count()
	if err != nil {
		return err
	}
	removed, err := remove()
	if err != nil {
		return err
	}
	if removed != total {
		return biz.ErrFinanceBillVersionConflict
	}
	return nil
}

// hydrateFinanceBillSettlementAccount 在账单写事务内重读账户并固化快照，不能信任请求端传来的快照。
func hydrateFinanceBillSettlementAccount(ctx context.Context, tx *ent.Tx, bill *biz.FinanceBill) error {
	return hydrateFinanceBillSettlementAccounts(ctx, tx, []*biz.FinanceBill{bill})
}

// hydrateFinanceBillSettlementAccounts 先按账户主键固定顺序取得共享锁，再逐账单校验账户事实。
// 这样批量建账不会按前端分组顺序与账户默认值切换形成反序锁等待。
func hydrateFinanceBillSettlementAccounts(ctx context.Context, tx *ent.Tx, bills []*biz.FinanceBill) error {
	accountIDs := make([]uuid.UUID, 0, len(bills))
	seen := make(map[uuid.UUID]struct{}, len(bills))
	for _, bill := range bills {
		if bill == nil || bill.SettlementAccountID == uuid.Nil || bill.OrganizationID == uuid.Nil || bill.SettlementPartyID == uuid.Nil || (bill.Direction != biz.OrderFeeReceivable && bill.Direction != biz.OrderFeePayable) || len(bill.Currency) != 3 {
			return biz.ErrFinanceBillSettlementAccountInvalid
		}
		if _, exists := seen[bill.SettlementAccountID]; !exists {
			seen[bill.SettlementAccountID] = struct{}{}
			accountIDs = append(accountIDs, bill.SettlementAccountID)
		}
	}
	sort.Slice(accountIDs, func(i, j int) bool { return accountIDs[i].String() < accountIDs[j].String() })
	accounts, err := tx.PartnerAccount.Query().Where(partneraccountent.IDIn(accountIDs...)).WithPartner().Order(partneraccountent.ByID()).ForShare().All(ctx)
	if err != nil {
		return mapEntError(err, nil, biz.ErrFinanceBillSettlementAccountInvalid)
	}
	accountsByID := make(map[uuid.UUID]*ent.PartnerAccount, len(accounts))
	for _, account := range accounts {
		accountsByID[account.ID] = account
	}
	for _, bill := range bills {
		account := accountsByID[bill.SettlementAccountID]
		if account == nil || account.PartnerID != bill.SettlementPartyID || account.Currency != bill.Currency || !account.Enabled {
			return biz.ErrFinanceBillSettlementAccountInvalid
		}
		partner, partnerErr := account.Edges.PartnerOrErr()
		if partnerErr != nil || partner.OrganizationID != bill.OrganizationID {
			return biz.ErrFinanceBillSettlementAccountInvalid
		}
		usage := partneraccountent.UsageRECEIVABLE
		if bill.Direction == biz.OrderFeePayable {
			usage = partneraccountent.UsagePAYABLE
		}
		if account.Usage != usage && account.Usage != partneraccountent.UsageBOTH {
			return biz.ErrFinanceBillSettlementAccountInvalid
		}
		bill.SettlementAccountName = account.Name
		bill.SettlementAccountHolder = account.AccountHolder
		bill.SettlementBankName = account.BankName
		bill.SettlementBankAccount = account.AccountNo
		bill.SettlementAccountCurrency = account.Currency
		bill.SettlementSwiftCode = account.SwiftCode
	}
	return nil
}

func entFeeSettlementDirection(fee *ent.OrderFee) biz.OrderFeeDirection {
	direction := biz.OrderFeeDirection(fee.Direction)
	if fee.EconomicEffect != orderfeeent.EconomicEffectDECREASE {
		return direction
	}
	if direction == biz.OrderFeeReceivable {
		return biz.OrderFeePayable
	}
	return biz.OrderFeeReceivable
}
func entFeeBillPurpose(fee *ent.OrderFee) biz.FinanceBillPurpose {
	return biz.FinanceBillNormal
}

func billNettingDeletionDependency() predicate.FinanceNettingAllocation {
	return financenettingallocationent.Or(
		financenettingallocationent.ActiveEQ(true),
		financenettingallocationent.HasNettingWith(financenettingent.StatusEQ(financenettingent.StatusDRAFT)),
	)
}

// billDeletionBlocker 是单张账单的删除阻断事实：需先回退的有效依赖（含回退动作、单据与权限），
// 以及来源费用被更正替代、没有有效明细两类不可回退的阻断。
type billDeletionBlocker struct {
	instructions []string
	details      []string
	permissions  []string
	superseded   bool
	hasActive    bool
}

func (b *billDeletionBlocker) addDependency(instruction, detail, permission string) {
	for _, existing := range b.details {
		if existing == detail {
			return
		}
	}
	b.instructions = append(b.instructions, instruction)
	b.details = append(b.details, detail)
	b.permissions = append(b.permissions, permission)
}

// deletable 与写入时的锁内复核同口径。
func (b *billDeletionBlocker) deletable() bool {
	return b.hasActive && !b.superseded && len(b.instructions) == 0
}

// reason 是列表与详情展示的不可删除原因；可删除时为空。
func (b *billDeletionBlocker) reason() string {
	switch {
	case len(b.instructions) > 0:
		return "请先" + strings.Join(b.instructions, "、") + "，再删除账单"
	case b.superseded:
		return "账单费用已被更正替代，不能删除"
	case !b.hasActive:
		return "账单没有有效费用，不能删除"
	default:
		return ""
	}
}

// loadBillDeletionBlockers 按账单 ID 批量加载删除阻断事实，查询次数与账单数量无关；
// 列表投影与删除写入共用，保证提示与拒绝口径一致。
func loadBillDeletionBlockers(ctx context.Context, client *ent.Client, billIDs []uuid.UUID) (map[uuid.UUID]*billDeletionBlocker, error) {
	blockers := make(map[uuid.UUID]*billDeletionBlocker, len(billIDs))
	for _, id := range billIDs {
		blockers[id] = &billDeletionBlocker{}
	}
	if len(billIDs) == 0 {
		return blockers, nil
	}
	exemptions, err := client.FinanceInvoiceExemption.Query().Where(financeinvoiceexemption.BillIDIn(billIDs...), financeinvoiceexemption.RevokedAtIsNil()).All(ctx)
	if err != nil {
		return nil, err
	}
	for _, item := range exemptions {
		blockers[item.BillID].addDependency("撤销无需发票标记", "invoice_exemption:"+item.BillID.String(), access.FinanceInvoiceExempt)
	}
	invoices, err := client.FinanceInvoiceBill.Query().Where(financeinvoicebillent.BillIDIn(billIDs...), financeinvoicebillent.ActiveEQ(true)).WithInvoice().Order(financeinvoicebillent.ByID()).All(ctx)
	if err != nil {
		return nil, err
	}
	for _, link := range invoices {
		head := link.Edges.Invoice
		action := "取消草稿发票"
		if string(head.Status) != "DRAFT" {
			action = "红冲已开具发票"
		}
		blockers[link.BillID].addDependency(action+" "+head.RecordNo, "invoice:"+head.ID.String(), access.FinanceInvoiceUpdate)
	}
	verifications, err := client.FinanceVerificationAllocation.Query().Where(verificationallocationent.BillIDIn(billIDs...), verificationallocationent.ActiveEQ(true)).WithVerification().Order(verificationallocationent.ByID()).All(ctx)
	if err != nil {
		return nil, err
	}
	for _, link := range verifications {
		head := link.Edges.Verification
		blockers[link.BillID].addDependency("反核销 "+head.VerificationNo, "verification:"+head.ID.String(), access.FinanceVerificationReverse)
	}
	nettings, err := client.FinanceNettingAllocation.Query().Where(financenettingallocationent.BillIDIn(billIDs...), billNettingDeletionDependency()).WithNetting().Order(financenettingallocationent.ByID()).All(ctx)
	if err != nil {
		return nil, err
	}
	for _, link := range nettings {
		head := link.Edges.Netting
		action := "反对冲"
		if head.Status == financenettingent.StatusDRAFT {
			action = "取消草稿对冲"
		}
		blockers[link.BillID].addDependency(action+" "+head.NettingNo, "netting:"+head.ID.String(), access.FinanceNettingReverse)
	}
	lines, err := client.FinanceBillLine.Query().Where(financebilllineent.BillIDIn(billIDs...), financebilllineent.ActiveEQ(true)).WithOrderFee(func(query *ent.OrderFeeQuery) {
		query.Select(orderfeeent.FieldID, orderfeeent.FieldSupersededByRequestID)
	}).All(ctx)
	if err != nil {
		return nil, err
	}
	for _, line := range lines {
		blocker := blockers[line.BillID]
		blocker.hasActive = true
		if line.Edges.OrderFee == nil || line.Edges.OrderFee.SupersededByRequestID != nil {
			blocker.superseded = true
		}
	}
	return blockers, nil
}

// billDeletionDependencies 返回需先回退的真实依赖与回退动作；整张账单释放占用后费用才回到未建账。
func billDeletionDependencies(ctx context.Context, client *ent.Client, bill *ent.FinanceBill) error {
	blockers, err := loadBillDeletionBlockers(ctx, client, []uuid.UUID{bill.ID})
	if err != nil {
		return err
	}
	blocker := blockers[bill.ID]
	if len(blocker.instructions) == 0 {
		return nil
	}
	return errors.Conflict("FINANCE_BILL_DELETION_BLOCKED", "请先按对应权限完成："+strings.Join(blocker.instructions, "；")+"；再删除整张账单 "+bill.BillNo+"（将释放该账单全部费用）").WithMetadata(map[string]string{"bill_id": bill.ID.String(), "bill_no": bill.BillNo, "dependencies": strings.Join(blocker.details, ","), "required_permissions": strings.Join(blocker.permissions, ","), "rollback_scope": "WHOLE_BILL"})
}
