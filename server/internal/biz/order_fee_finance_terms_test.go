package biz

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

func TestFinanceTermsRecalculatesTaxFromOriginalPrice(t *testing.T) {
	for _, tc := range []struct {
		name      string
		inclusive bool
		rate      string
		wantGross string
		wantNet   string
		wantTax   string
		wantBase  string
	}{
		{"未税价加税一次", false, "17.25", "117.25", "100", "17.25", "820.75"},
		{"含税价保持总额", true, "25", "100", "80", "20", "700"},
		{"显式零税率", false, "0", "100", "100", "0", "700"},
		{"最高税率", false, "100", "200", "100", "100", "1400"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			fee := &OrderFee{
				Quantity: decimal.NewFromInt(2), UnitPrice: decimal.NewFromInt(50), TotalAmount: decimal.NewFromInt(106),
				TaxInclusive: tc.inclusive, ExchangeRate: decimal.NewFromInt(7), ExchangeRateSource: ExchangeRateSourceManual,
			}
			tax := decimal.RequireFromString(tc.rate)
			uc := &OrderFeeUsecase{}
			if err := uc.applyFinanceTerms(context.Background(), uuid.Nil, uuid.Nil, fee, OrderFeeFinanceTermsAdjustment{TaxRate: &tax}, nil); err != nil {
				t.Fatal(err)
			}
			if fee.TotalAmount.String() != tc.wantGross || fee.NetAmount.String() != tc.wantNet || fee.TaxAmount.String() != tc.wantTax ||
				fee.BaseCurrencyAmount.String() != tc.wantBase || fee.ExchangeRateSource != ExchangeRateSourceManual {
				t.Fatalf("调税后金额或汇率来源不符: %+v", fee)
			}
		})
	}
}
