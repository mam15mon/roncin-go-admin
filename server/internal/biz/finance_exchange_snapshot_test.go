package biz

import (
	"testing"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

func TestFinanceHeadersRequireConsistentExchangeSnapshots(t *testing.T) {
	settingA, settingB := uuid.New(), uuid.New()
	settingACopy := settingA
	for _, tc := range []struct {
		name          string
		secondRate    string
		secondDate    string
		secondSource  string
		secondSetting *uuid.UUID
		wantRate      string
		wantSource    string
		wantDate      string
		wantSetting   *uuid.UUID
	}{
		{"同数值同日期同设置保留周汇率", "7.2000", "2026-11-23", ExchangeRateSourceWeekly, &settingACopy, "7.2", ExchangeRateSourceWeekly, "2026-11-23", &settingA},
		{"同周同数值不同日期必须派生", "7.2", "2026-11-24", ExchangeRateSourceWeekly, &settingA, "7.2", ExchangeRateSourceDerived, "", nil},
		{"同数值缺少日期必须派生", "7.2", "", ExchangeRateSourceWeekly, &settingA, "7.2", ExchangeRateSourceDerived, "", nil},
		{"同数值同日期不同来源必须派生", "7.2", "2026-11-23", ExchangeRateSourceBOCSync, &settingA, "7.2", ExchangeRateSourceDerived, "", nil},
		{"同数值同日期缺少来源必须派生", "7.2", "2026-11-23", "", &settingA, "7.2", ExchangeRateSourceDerived, "", nil},
		{"同数值同日期不同设置必须派生", "7.2", "2026-11-23", ExchangeRateSourceWeekly, &settingB, "7.2", ExchangeRateSourceDerived, "", nil},
		{"同数值同日期缺少设置必须派生", "7.2", "2026-11-23", ExchangeRateSourceWeekly, nil, "7.2", ExchangeRateSourceDerived, "", nil},
		{"不同数值按金额加权而非算术平均", "7.0", "2026-11-23", ExchangeRateSourceWeekly, &settingA, "7.1333", ExchangeRateSourceDerived, "", nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			first := &FinanceBillLine{
				Currency: "USD", BaseCurrency: "CNY", Active: true,
				TotalAmount: decimal.NewFromInt(100), NetAmount: decimal.NewFromInt(100),
				ExchangeRate: decimal.RequireFromString("7.2"), BaseCurrencyAmount: decimal.NewFromInt(720),
				ExchangeRateSource: ExchangeRateSourceWeekly, ExchangeRateDate: "2026-11-23", ExchangeRateSettingID: &settingA,
			}
			secondRate := decimal.RequireFromString(tc.secondRate)
			second := &FinanceBillLine{
				Currency: "USD", BaseCurrency: "CNY", Active: true,
				TotalAmount: decimal.NewFromInt(50), NetAmount: decimal.NewFromInt(50),
				ExchangeRate: secondRate, BaseCurrencyAmount: secondRate.Mul(decimal.NewFromInt(50)),
				ExchangeRateSource: tc.secondSource, ExchangeRateDate: tc.secondDate, ExchangeRateSettingID: tc.secondSetting,
			}
			wantBase := first.BaseCurrencyAmount.Add(second.BaseCurrencyAmount)
			for _, lines := range [][]*FinanceBillLine{{first, second}, {second, first}} {
				// 预填旧快照，验证重算进入派生分支时不会残留之前的日期或设置。
				bill := &FinanceBill{Currency: "USD", BaseCurrency: "CNY", ExchangeRateSource: ExchangeRateSourceWeekly, ExchangeRateDate: first.ExchangeRateDate, ExchangeRateSettingID: &settingA}
				if err := RecomputeFinanceBillAmounts(bill, lines); err != nil {
					t.Fatal(err)
				}
				if !bill.ExchangeRate.Equal(decimal.RequireFromString(tc.wantRate)) || bill.ExchangeRateSource != tc.wantSource || bill.ExchangeRateDate != tc.wantDate || !uuidPointersEqual(bill.ExchangeRateSettingID, tc.wantSetting) || !bill.BaseCurrencyAmount.Equal(wantBase) {
					t.Fatalf("账单汇率快照不符: rate=%s source=%s date=%s setting=%v base=%s", bill.ExchangeRate, bill.ExchangeRateSource, bill.ExchangeRateDate, bill.ExchangeRateSettingID, bill.BaseCurrencyAmount)
				}
				date, source, rate := first.ExchangeRateDate, ExchangeRateSourceWeekly, first.ExchangeRate
				invoice := &FinanceInvoice{TotalAmount: decimal.NewFromInt(150), ExchangeRate: &rate, ExchangeRateSource: &source, ExchangeRateDate: &date, ExchangeRateSettingID: &settingA}
				if err := deriveInvoiceHeaderExchangeRate(invoice, lines, wantBase); err != nil {
					t.Fatal(err)
				}
				wantDate := (*string)(nil)
				if tc.wantDate != "" {
					wantDate = &tc.wantDate
				}
				if !invoice.ExchangeRate.Equal(bill.ExchangeRate) || *invoice.ExchangeRateSource != bill.ExchangeRateSource || !uuidPointersEqual(invoice.ExchangeRateSettingID, bill.ExchangeRateSettingID) || !invoice.BaseCurrencyAmount.Equal(wantBase) || (invoice.ExchangeRateDate == nil) != (wantDate == nil) || (wantDate != nil && *invoice.ExchangeRateDate != *wantDate) {
					t.Fatalf("发票必须与账单遵循相同快照规则: %+v", invoice)
				}
			}
		})
	}
}

func TestFinanceHeadersPreserveSharedOptionalMetadata(t *testing.T) {
	for _, tc := range []struct {
		name       string
		source     string
		date       string
		wantSource string
		wantDate   string
	}{
		{"手工汇率均无设置可直接继承", ExchangeRateSourceManual, "2026-11-23", ExchangeRateSourceManual, "2026-11-23"},
		{"共同无日期不伪造日期", ExchangeRateSourceSystem, "", ExchangeRateSourceSystem, ""},
		{"来源均缺失不能沿用旧表头元数据", "", "2026-11-23", ExchangeRateSourceDerived, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			first := &FinanceBillLine{
				Currency: "CNY", BaseCurrency: "CNY", Active: true,
				TotalAmount: decimal.NewFromInt(100), NetAmount: decimal.NewFromInt(100), BaseCurrencyAmount: decimal.NewFromInt(100),
				ExchangeRate: decimal.NewFromInt(1), ExchangeRateSource: tc.source, ExchangeRateDate: tc.date,
			}
			second := *first
			lines := []*FinanceBillLine{first, &second}
			oldSetting := uuid.New()
			bill := &FinanceBill{Currency: "CNY", BaseCurrency: "CNY", ExchangeRateSource: ExchangeRateSourceWeekly, ExchangeRateDate: "2026-11-01", ExchangeRateSettingID: &oldSetting}
			if err := RecomputeFinanceBillAmounts(bill, lines); err != nil {
				t.Fatal(err)
			}
			invoice := &FinanceInvoice{TotalAmount: decimal.NewFromInt(200)}
			if err := deriveInvoiceHeaderExchangeRate(invoice, lines, decimal.NewFromInt(200)); err != nil {
				t.Fatal(err)
			}
			date := ""
			if invoice.ExchangeRateDate != nil {
				date = *invoice.ExchangeRateDate
			}
			if bill.ExchangeRateSource != tc.wantSource || bill.ExchangeRateDate != tc.wantDate || bill.ExchangeRateSettingID != nil || *invoice.ExchangeRateSource != tc.wantSource || date != tc.wantDate || invoice.ExchangeRateSettingID != nil {
				t.Fatalf("共同可空元数据不应保留旧值或改变来源: bill=%+v invoice=%+v", bill, invoice)
			}
		})
	}
}
