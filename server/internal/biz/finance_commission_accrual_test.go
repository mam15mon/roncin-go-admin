package biz

import (
	"testing"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

func TestAccrueOrderCommission(t *testing.T) {
	rule := uuid.New()
	slices := []CommissionAccrualSlice{
		{Revenue: decimal.NewFromInt(100), RuleID: rule, RuleVersion: 1, Basis: CommissionBasisRealizedProfit, RatePercent: decimal.NewFromInt(10)},
		{Revenue: decimal.NewFromInt(200), RuleID: rule, RuleVersion: 1, Basis: CommissionBasisRealizedProfit, RatePercent: decimal.NewFromInt(10)},
		{Revenue: decimal.NewFromInt(100), RuleID: rule, RuleVersion: 2, Basis: CommissionBasisRealizedProfit, RatePercent: decimal.NewFromInt(20)},
		{Revenue: decimal.NewFromInt(100)},
	}
	got, bases, err := AccrueOrderCommission(decimal.NewFromInt(1000), decimal.NewFromInt(600), slices)
	if err != nil || !got.Equal(decimal.NewFromInt(20)) {
		t.Fatalf("跨版本累计提成 = %s, %v，期望 20", got, err)
	}
	if len(bases) != 2 || !bases[0].BaseAmount.Equal(decimal.NewFromInt(120)) ||
		!bases[1].BaseAmount.Equal(decimal.NewFromInt(40)) {
		t.Fatalf("应返回按同版本方案归并的实际计提基数: %+v", bases)
	}
	got, _, err = AccrueOrderCommission(decimal.NewFromInt(1000), decimal.NewFromInt(1200), slices)
	if err != nil || !got.IsZero() {
		t.Fatalf("亏损订单累计提成 = %s, %v，期望 0", got, err)
	}
}

func TestAccrueOrderCommissionRoundsAfterGrouping(t *testing.T) {
	slice := CommissionAccrualSlice{
		Revenue: decimal.RequireFromString("0.00000003"), RuleID: uuid.New(), RuleVersion: 1,
		Basis: CommissionBasisRealizedRevenue, RatePercent: decimal.NewFromInt(10),
	}
	got, _, err := AccrueOrderCommission(decimal.NewFromInt(1), decimal.Zero, []CommissionAccrualSlice{slice, slice})
	if err != nil || !got.Equal(decimal.RequireFromString("0.00000001")) {
		t.Fatalf("累计后舍入 = %s, %v，期望 0.00000001", got, err)
	}
}
