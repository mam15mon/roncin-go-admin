package biz

import (
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

// deriveFinanceHeaderExchangeRate 供账单与发票共用：只有完整来源快照一致才可继承，
// 汇率数值相同但日期、来源或设置不同也须派生，不能拼接出不属于任何来源的快照。
// 调用方已校验来源行非空，且原币与本位币合计均为正数。
func deriveFinanceHeaderExchangeRate(lines []*FinanceBillLine, total, base decimal.Decimal) (decimal.Decimal, string, string, *uuid.UUID) {
	first := lines[0]
	sameSnapshot := first.ExchangeRateSource != ""
	for _, line := range lines[1:] {
		if !line.ExchangeRate.Equal(first.ExchangeRate) ||
			line.ExchangeRateSource != first.ExchangeRateSource ||
			line.ExchangeRateDate != first.ExchangeRateDate ||
			!uuidPointersEqual(line.ExchangeRateSettingID, first.ExchangeRateSettingID) {
			sameSnapshot = false
			break
		}
	}
	if sameSnapshot {
		return first.ExchangeRate, first.ExchangeRateSource, first.ExchangeRateDate, first.ExchangeRateSettingID
	}
	weighted := base.Div(total).RoundBank(4)
	if !weighted.IsPositive() {
		weighted = base.Div(total).RoundBank(8)
	}
	return weighted, ExchangeRateSourceDerived, "", nil
}
