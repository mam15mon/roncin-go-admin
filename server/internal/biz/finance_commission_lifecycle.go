package biz

import (
	"github.com/shopspring/decimal"
)

func CalculateCommissionAmount(realizedRevenue, realizedProfit, ratePercent decimal.Decimal, basis CommissionCalculationBasis) (decimal.Decimal, decimal.Decimal, error) {
	base := realizedProfit
	if basis == CommissionBasisRealizedRevenue {
		base = realizedRevenue
	} else if basis != CommissionBasisRealizedProfit {
		return decimal.Zero, decimal.Zero, ErrCommissionRuleInvalid
	}
	if base.IsNegative() {
		base = decimal.Zero
	}
	return base.Round(8), base.Mul(ratePercent).Div(decimal.NewFromInt(100)).Round(8), nil
}
func CalculateCommissionLine(realizedRevenue, totalReceivable, totalPayable, ratePercent decimal.Decimal, basis CommissionCalculationBasis) (decimal.Decimal, decimal.Decimal, decimal.Decimal, decimal.Decimal, error) {
	if !realizedRevenue.IsPositive() || !totalReceivable.IsPositive() || totalPayable.IsNegative() {
		return decimal.Zero, decimal.Zero, decimal.Zero, decimal.Zero, ErrCommissionSource
	}
	allocatedCost := realizedRevenue.Mul(totalPayable).Div(totalReceivable).Round(8)
	realizedProfit := realizedRevenue.Sub(allocatedCost).Round(8)
	base, amount, err := CalculateCommissionAmount(realizedRevenue, realizedProfit, ratePercent, basis)
	if err != nil {
		return decimal.Zero, decimal.Zero, decimal.Zero, decimal.Zero, err
	}
	return allocatedCost, realizedProfit, base, amount, nil
}
func CommissionNetBase(baseCurrencyAmount, netAmount, totalAmount decimal.Decimal) decimal.Decimal {
	if totalAmount.IsZero() {
		return decimal.Zero
	}
	return baseCurrencyAmount.Mul(netAmount).Div(totalAmount).RoundBank(8)
}
