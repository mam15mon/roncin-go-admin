package data

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/financebillline"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfee"
)

// TestFinanceBillReplacementFeeIsOrdinaryPostgres 验证改单替代费用在财务里就是普通费用：
// 替代费用所在账单可加入同范围普通费用，普通账单也可加入替代费用。
func TestFinanceBillReplacementFeeIsOrdinaryPostgres(t *testing.T) {
	data, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	f := newFinanceInvoicePostgresFixture(t, data)
	ctx := context.Background()
	scope := []uuid.UUID{f.organizationID}
	repo := NewFinanceBillRepo(data)
	uc := biz.NewFinanceBillUsecase(repo, biz.NewExchangeRateUsecase(NewExchangeRateRepo(data), nil), data, nil)

	original := correctionFinanceFee(t, f, "scope-original", "100", nil, nil, orderfee.EconomicEffectINCREASE)
	request := correctionFinanceApprove(t, f, original)
	replacement := correctionFinanceFee(t, f, "scope-replacement", "120", &original.ID, &request.ID, orderfee.EconomicEffectINCREASE)
	replacementBill := correctionFinanceBill(t, f, "scope-corrected", replacement)
	normalFee := correctionFinanceFee(t, f, "scope-normal", "20", nil, nil, orderfee.EconomicEffectINCREASE)

	loaded, err := repo.Get(ctx, scope, replacementBill.ID)
	if err != nil {
		t.Fatal(err)
	}
	candidates, err := uc.ListFeeCandidates(ctx, scope, replacementBill.ID, biz.FinanceBillFeeCandidateFilter{Page: 1, PageSize: 200})
	if err != nil || candidates.Total != 1 || len(candidates.Items) != 1 || candidates.Items[0].Fee.ID != normalFee.ID {
		t.Fatalf("替代费用账单的候选应包含同范围普通费用: result=%#v err=%v", candidates, err)
	}
	updated, err := uc.UpdateFees(ctx, scope, f.actorID, biz.UpdateFinanceBillFeesInput{ID: replacementBill.ID, ExpectedVersion: loaded.Version, AddFeeIDs: []uuid.UUID{normalFee.ID}})
	if err != nil || updated.FeeCount != 2 || updated.TotalAmount.String() != "140" {
		t.Fatalf("替代费用与普通费用应可同单: bill=%#v err=%v", updated, err)
	}

	other := correctionFinanceFee(t, f, "scope-other-original", "50", nil, nil, orderfee.EconomicEffectINCREASE)
	otherRequest := correctionFinanceApprove(t, f, other)
	otherReplacement := correctionFinanceFee(t, f, "scope-other-replacement", "5", &other.ID, &otherRequest.ID, orderfee.EconomicEffectINCREASE)
	normalBill := correctionFinanceBill(t, f, "scope-normal-bill", correctionFinanceFee(t, f, "scope-normal-2", "20", nil, nil, orderfee.EconomicEffectINCREASE))
	merged, err := uc.UpdateFees(ctx, scope, f.actorID, biz.UpdateFinanceBillFeesInput{ID: normalBill.ID, ExpectedVersion: normalBill.Version, AddFeeIDs: []uuid.UUID{otherReplacement.ID}})
	if err != nil || merged.FeeCount != 2 || merged.TotalAmount.String() != "25" {
		t.Fatalf("普通账单应可加入替代费用: bill=%#v err=%v", merged, err)
	}
}

func TestFinanceBillEditAfterFeeRemovalPostgres(t *testing.T) {
	data, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	f := newBillFeeUpdateFixture(t, data)
	f.createExchangeRateSetting("7.20000000")
	removedID := f.fee(billFeeSpec{key: "edit-removed", total: "100", currency: "USD", rate: "7"})
	keptID := f.fee(billFeeSpec{key: "edit-kept", total: "50", currency: "USD", rate: "7"})
	bill := f.bill("edit-history", f.usdAccountID, removedID, keptID)
	updated, err := f.update(bill.ID, bill.Version, nil, []uuid.UUID{removedID})
	if err != nil {
		t.Fatal(err)
	}
	history := data.db.FinanceBillLine.Query().Where(financebillline.BillIDEQ(bill.ID), financebillline.OrderFeeIDEQ(removedID)).OnlyX(f.ctx)
	if err := data.db.OrderFee.DeleteOneID(removedID).Exec(f.ctx); err != nil {
		t.Fatalf("已释放的普通费用应允许删除: %v", err)
	}
	note := "费用移除后继续编辑账单"
	result, err := f.usecase.Update(f.ctx, f.scope, f.actorID, biz.UpdateFinanceBillInput{
		ID: bill.ID, ExpectedVersion: updated.Version, BillDate: updated.BillDate, SettlementAccountID: updated.SettlementAccountID,
		PaymentTermsDays: updated.PaymentTermsDays, DueDate: updated.DueDate, EstimatedInvoiceCurrency: updated.EstimatedInvoiceCurrency, EstimatedInvoiceRate: updated.EstimatedInvoiceRate, Note: &note,
	})
	if err != nil || result.Version != updated.Version+1 || result.TotalAmount.String() != "50" || result.Note == nil || *result.Note != note {
		t.Fatalf("编辑应只依赖当前活动费用: result=%#v err=%v", result, err)
	}
	f.requireBillConsistent(bill.ID, keptID)
	storedHistory := data.db.FinanceBillLine.GetX(f.ctx, history.ID)
	if storedHistory.Active || storedHistory.TotalAmount != history.TotalAmount || storedHistory.BaseCurrencyAmount != history.BaseCurrencyAmount || storedHistory.OrderFeeID != uuid.Nil {
		t.Fatal("历史释放行应保留原金额且不参与重算，来源删除后仅清除引用")
	}
}
