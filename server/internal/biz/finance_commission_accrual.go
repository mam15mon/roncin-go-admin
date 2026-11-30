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

// CommissionAccrualBasis 保存同版方案实际采用的计提基数，供员工及财务复核。
type CommissionAccrualBasis struct {
	RuleID      uuid.UUID                  `json:"ruleId"`
	RuleVersion uint64                     `json:"ruleVersion"`
	Basis       CommissionCalculationBasis `json:"basis"`
	Rate        decimal.Decimal            `json:"rate"`
	BaseAmount  decimal.Decimal            `json:"baseAmount"`
}

// AccrueOrderCommission 按订单归并同版方案的回款金额，再复用不含税提成算法。
func AccrueOrderCommission(receivable, payable decimal.Decimal, slices []CommissionAccrualSlice) (decimal.Decimal, []CommissionAccrualBasis, error) {
	type ruleKey struct {
		id      uuid.UUID
		version uint64
	}
	groups := make(map[ruleKey]CommissionAccrualSlice)
	keys := make([]ruleKey, 0)
	for _, slice := range slices {
		if slice.Revenue.IsNegative() {
			return decimal.Zero, nil, ErrCommissionSource
		}
		// 没有适用方案的切片不产生提成。
		if slice.RuleID == uuid.Nil {
			continue
		}
		key := ruleKey{id: slice.RuleID, version: slice.RuleVersion}
		if group, exists := groups[key]; exists {
			if group.Basis != slice.Basis || !group.RatePercent.Equal(slice.RatePercent) {
				return decimal.Zero, nil, ErrCommissionRuleInvalid
			}
			slice.Revenue = group.Revenue.Add(slice.Revenue)
		} else {
			keys = append(keys, key)
		}
		groups[key] = slice
	}

	total := decimal.Zero
	bases := make([]CommissionAccrualBasis, 0, len(keys))
	for _, key := range keys {
		group := groups[key]
		if receivable.IsNegative() || payable.IsNegative() {
			return decimal.Zero, nil, ErrCommissionSource
		}
		if group.Revenue.IsZero() {
			continue
		}
		_, _, base, amount, err := CalculateCommissionLine(group.Revenue, receivable, payable, group.RatePercent, group.Basis)
		if err != nil {
			return decimal.Zero, nil, err
		}
		bases = append(bases, CommissionAccrualBasis{RuleID: key.id, RuleVersion: key.version, Basis: group.Basis, Rate: group.RatePercent, BaseAmount: base})
		total = total.Add(amount)
	}
	return total, bases, nil
}
