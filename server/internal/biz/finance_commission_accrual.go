package biz

import (
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

// CommissionAccrualSlice 保存一个已实现回款切片及发生日适用的方案。
type CommissionAccrualSlice struct {
	EffectiveDate string
	Revenue       decimal.Decimal
	RuleID        uuid.UUID
	RuleVersion   uint64
	Basis         CommissionCalculationBasis
	RatePercent   decimal.Decimal
}

// AccrueOrderCommission 按订单归并同版方案的回款金额，再复用不含税提成算法。
func AccrueOrderCommission(receivable, payable decimal.Decimal, slices []CommissionAccrualSlice) (decimal.Decimal, error) {
	type ruleKey struct {
		id      uuid.UUID
		version uint64
	}
	groups := make(map[ruleKey]CommissionAccrualSlice)
	for _, slice := range slices {
		if slice.Revenue.IsNegative() {
			return decimal.Zero, ErrCommissionSource
		}
		// 没有适用方案的切片不产生提成。
		if slice.RuleID == uuid.Nil {
			continue
		}
		key := ruleKey{id: slice.RuleID, version: slice.RuleVersion}
		if group, exists := groups[key]; exists {
			if group.Basis != slice.Basis || !group.RatePercent.Equal(slice.RatePercent) {
				return decimal.Zero, ErrCommissionRuleInvalid
			}
			slice.Revenue = group.Revenue.Add(slice.Revenue)
		}
		groups[key] = slice
	}

	total := decimal.Zero
	for _, group := range groups {
		amount, err := CommissionEconomicTarget(CommissionCalculationVersion, group.Basis, group.Revenue, receivable, payable, group.RatePercent)
		if err != nil {
			return decimal.Zero, err
		}
		total = total.Add(amount)
	}
	return total, nil
}
