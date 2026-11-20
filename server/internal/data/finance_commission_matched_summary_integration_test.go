package data

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/shopspring/decimal"
)

// 提成列表筛选合计按状态分组，有效金额与逐行映射同口径：只计已确认/已发放调整，
// 冲减取负，草稿调整不计入；CNY 侧按主单汇率快照折算。
func TestCommissionListMatchedSummaryPostgres(t *testing.T) {
	f := newCommissionPostgresFixture(t)
	ctx := context.Background()
	repo := NewCommissionRepo(f.data)
	uc := f.newUsecase(repo)
	created, err := uc.Create(ctx, f.organizationID, f.actorID, f.input("matched-summary"))
	if err != nil {
		t.Fatal(err)
	}
	created, err = uc.Confirm(ctx, f.organizationID, f.actorID, created.ID, created.Version)
	if err != nil {
		t.Fatal(err)
	}
	for _, adj := range []struct {
		direction biz.CommissionAdjustmentDirection
		amount    int64
		confirm   bool
	}{
		{biz.CommissionAdjustmentIncrease, 3, true},
		{biz.CommissionAdjustmentDecrease, 1, true},
		{biz.CommissionAdjustmentIncrease, 100, false},
	} {
		item, err := uc.CreateAdjustment(ctx, f.organizationID, f.actorID, biz.CreateCommissionAdjustmentInput{
			CommissionID: created.ID, OrderID: f.orderID, Direction: adj.direction,
			Amount: decimal.NewFromInt(adj.amount), Reason: "筛选合计核验", IdempotencyKey: uuid.NewString(),
		})
		if err != nil {
			t.Fatal(err)
		}
		if adj.confirm {
			if _, err := uc.ConfirmAdjustment(ctx, f.organizationID, f.actorID, item.ID, item.Version); err != nil {
				t.Fatal(err)
			}
		}
	}

	result, err := repo.ListScoped(ctx, []uuid.UUID{f.organizationID}, biz.CommissionFilter{Page: 1, PageSize: 20})
	if err != nil || result.Total != 1 || len(result.Items) != 1 {
		t.Fatalf("列表结果不符: %+v err=%v", result, err)
	}
	row := result.Items[0]
	if !row.EffectiveCommissionAmount.Equal(row.CommissionAmount.Add(decimal.NewFromInt(2))) {
		t.Fatalf("逐行有效提成应只含已确认调整: %+v", row)
	}
	summary := result.MatchedSummary
	if summary.Count != 1 || len(summary.Amounts) != 1 {
		t.Fatalf("筛选合计分组不符: %+v", summary)
	}
	got := summary.Amounts[0]
	if got.Direction != string(biz.CommissionConfirmed) || got.Currency != row.BaseCurrency || got.BaseCurrency == nil || *got.BaseCurrency != "CNY" || got.BaseAmount == nil || got.UnconvertedCount != 0 {
		t.Fatalf("筛选合计维度不符: %+v", got)
	}
	if !got.Amount.Equal(row.EffectiveCommissionAmount) || !got.BaseAmount.Equal(row.CNYEffectiveCommissionAmount) {
		t.Fatalf("筛选合计金额应与逐行有效提成一致: got=%s/%s want=%s/%s", got.Amount, got.BaseAmount, row.EffectiveCommissionAmount, row.CNYEffectiveCommissionAmount)
	}

	empty, err := repo.ListScoped(ctx, []uuid.UUID{f.organizationID}, biz.CommissionFilter{Page: 1, PageSize: 20, Status: biz.CommissionPaid})
	if err != nil || empty.Total != 0 || empty.MatchedSummary.Count != 0 || len(empty.MatchedSummary.Amounts) != 0 {
		t.Fatalf("无匹配时合计应为空: %+v err=%v", empty, err)
	}
}
