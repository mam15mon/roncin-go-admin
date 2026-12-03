package data

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
)

// TestFinanceBillCreationPostgres 验证账单创建人和对冲后的账单字段保护。
func TestFinanceBillCreationPostgres(t *testing.T) {
	data, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	ctx := context.Background()

	t.Run("单张建账记录实际创建人", func(t *testing.T) {
		fixture := newFinanceBillPostgresFixture(t, data)
		feeID := fixture.createUnbilledFee("auto-confirm")
		created, err := fixture.newUsecase(NewFinanceBillRepo(data)).Create(ctx, fixture.organizationID, fixture.actorID, biz.CreateFinanceBillInput{
			FeeIDs: []uuid.UUID{feeID}, BillDate: financeBillIntegrationDate, IdempotencyKey: "bill-auto-confirm-" + fixture.suffix, SettlementAccountID: fixture.accountID,
		})
		if err != nil {
			t.Fatalf("建账失败: %v", err)
		}
		if created.CreatedBy != fixture.actorID || created.Version != 1 {
			t.Fatalf("新账单应记录实际建账人和初始版本: %#v", created)
		}
	})

	t.Run("受保护账单只允许改备注、对账标题与到期日", func(t *testing.T) {
		f := newFeeLedgerPostgresFixture(t, data)
		usecase := f.newUsecase(NewFinanceBillRepo(data))
		feeID := f.createLedgerFee("protected-update", "100")
		bill := f.createConfirmedBill("protected-update", "100", financeBillIntegrationDate)
		f.linkBillFee("protected-update", bill, feeID, "100")
		netting, allocation := f.createNetting("protected-update", "CONFIRMED", bill, "100", true)

		_, err := usecase.Update(ctx, []uuid.UUID{f.organizationID}, f.actorID, biz.UpdateFinanceBillInput{
			ID: bill.ID, ExpectedVersion: bill.Version, SettlementAccountID: f.usdAccountID,
		})
		if !errors.Is(err, biz.ErrFinanceBillProtectedFields) {
			t.Fatalf("对冲后改结算账户应拒绝，实际 %v", err)
		}
		unchanged, err := data.db.FinanceBill.Get(ctx, bill.ID)
		if err != nil || unchanged.Version != bill.Version || unchanged.BillDate != bill.BillDate {
			t.Fatalf("拒绝时不得写入: %#v %v", unchanged, err)
		}

		note, title, dueDate := "受保护后补充备注", "受保护对账抬头", time.Now().In(biz.ExchangeRateBusinessLocation()).AddDate(0, 0, 30).Format("2006-01-02")
		updated, err := usecase.Update(ctx, []uuid.UUID{f.organizationID}, f.actorID, biz.UpdateFinanceBillInput{
			ID: bill.ID, ExpectedVersion: bill.Version, BillDate: financeBillIntegrationDate, SettlementAccountID: f.accountID,
			Note: &note, StatementTitle: &title, DueDate: &dueDate,
		})
		if err != nil {
			t.Fatalf("受保护账单改备注失败: %v", err)
		}
		if updated.Version != bill.Version+1 || updated.Note == nil || *updated.Note != note || updated.StatementTitle == nil || *updated.StatementTitle != title || updated.DueDate == nil || *updated.DueDate != dueDate {
			t.Fatalf("受保护更新字段错误: %#v", updated)
		}
		if updated.TotalAmount.StringFixed(8) != bill.TotalAmount || updated.BaseCurrencyAmount.StringFixed(8) != bill.BaseCurrencyAmount || updated.ExchangeRate.StringFixed(8) != bill.ExchangeRate || updated.BillDate != bill.BillDate {
			t.Fatalf("受保护更新不得改金额或汇率: %#v", updated)
		}

		// 删除对冲后恢复编辑，沿用原日期与汇率。
		data.db.FinanceNettingAllocation.DeleteOneID(allocation.ID).ExecX(ctx)
		data.db.FinanceNetting.DeleteOneID(netting.ID).ExecX(ctx)
		released, err := usecase.Update(ctx, []uuid.UUID{f.organizationID}, f.actorID, biz.UpdateFinanceBillInput{
			ID: bill.ID, ExpectedVersion: updated.Version, BillDate: "2026-08-31", SettlementAccountID: f.accountID,
		})
		if err != nil {
			t.Fatalf("撤销对冲后普通更新应允许且保留原日期: %v", err)
		}
		if released.BillDate != bill.BillDate || released.Version != updated.Version+1 {
			t.Fatalf("解除保护后更新结果错误: %#v", released)
		}
	})

}
