package biz

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

type invoiceRegistrationProfileStub struct {
	FinanceInvoiceRepo
	profile *PartnerInvoiceProfile
}

func (s *invoiceRegistrationProfileStub) LoadInvoiceProfile(context.Context, uuid.UUID, uuid.UUID, uuid.UUID) (*PartnerInvoiceProfile, error) {
	return s.profile, nil
}

type invoiceForbiddenRateRepoStub struct {
	exchangeRateRepoStub
	called bool
}

func (s *invoiceForbiddenRateRepoStub) ResolveRate(_ context.Context, _ uuid.UUID, _ OrderFeeDirection, _, _, _ string) (ResolvedRate, error) {
	s.called = true
	return ResolvedRate{}, ErrExchangeRateMissing
}

func TestInvoiceRegistrationInheritsBillLineRatesAndSupportsMultiRateDerived(t *testing.T) {
	org, party, profileID := uuid.New(), uuid.New(), uuid.New()
	settingA, settingB := uuid.New(), uuid.New()
	repo := &invoiceRegistrationProfileStub{profile: &PartnerInvoiceProfile{ID: profileID, InvoiceTitle: "测试抬头", TaxpayerIdentificationNo: "TAX", Enabled: true}}
	rates := &invoiceForbiddenRateRepoStub{exchangeRateRepoStub: exchangeRateRepoStub{rateContext: &ExchangeRateContext{OwnerOrganizationID: org, BaseCurrency: "CNY"}}}
	uc := NewFinanceInvoiceUsecase(repo, NewOrderConfigUsecase(orderConfigNumberStub{}), NewExchangeRateUsecase(rates, nil), nil)

	t.Run("单汇率账单直接继承汇率且不按开票日查周汇率", func(t *testing.T) {
		for _, tc := range []struct {
			name      string
			direction OrderFeeDirection
			rate      string
			source    string
			rateDate  string
			setting   *uuid.UUID
		}{
			{"应收周汇率", OrderFeeReceivable, "7.2", ExchangeRateSourceWeekly, "2026-09-10", &settingA},
			{"应付手工汇率", OrderFeePayable, "6.95", ExchangeRateSourceManual, "2026-09-12", nil},
		} {
			t.Run(tc.name, func(t *testing.T) {
				feeID, lineID := uuid.New(), uuid.New()
				rate := decimal.RequireFromString(tc.rate)
				total := decimal.NewFromInt(100)
				bill := &FinanceBill{
					ID: uuid.New(), OrganizationID: org, Direction: tc.direction, SettlementPartyID: party,
					Currency: "USD", BaseCurrency: "CNY",
					Lines: []*FinanceBillLine{{
						ID: lineID, OrderFeeID: feeID, Active: true, Currency: "USD", BaseCurrency: "CNY",
						TotalAmount: total, ExchangeRate: rate, ExchangeRateSource: tc.source,
						ExchangeRateDate: tc.rateDate, ExchangeRateSettingID: tc.setting,
						BaseCurrencyAmount: total.Mul(rate).RoundBank(8),
					}},
				}
				// 部分开票 40 USD，开票日期在无周汇率的另一周
				input := FinanceInvoiceRegistrationInput{
					InvoiceProfileID: profileID, InvoiceType: FinanceInvoiceDigitalNormal,
					TaxInvoiceNo: "INV-PART-" + string(tc.direction), InvoiceDate: "2026-11-28",
					TotalAmount: decimal.NewFromInt(40),
					Allocations: []FinanceInvoiceAllocationInput{{
						BillID: bill.ID, ExpectedVersion: 1, Amount: decimal.NewFromInt(40),
						Fees: []FinanceInvoiceFeeInput{{OrderFeeID: feeID, Amount: decimal.NewFromInt(40), TaxAmount: decimal.NewFromInt(3)}},
					}},
				}
				invoices, err := uc.buildRegistrationInvoices(context.Background(), org, []FinanceInvoiceRegistrationInput{input}, &FinanceInvoiceRegistrationBalances{Bills: []*FinanceBill{bill}}, nil)
				if err != nil {
					t.Fatalf("应直接继承账单行汇率而不依赖开票周汇率: %v", err)
				}
				if rates.called {
					t.Fatal("发票登记不得调用周汇率解析")
				}
				got := invoices[0]
				wantBase := decimal.NewFromInt(40).Mul(rate).RoundBank(8)
				if !got.ExchangeRate.Equal(rate) || *got.ExchangeRateSource != tc.source || *got.ExchangeRateDate != tc.rateDate ||
					!uuidPointersEqual(got.ExchangeRateSettingID, tc.setting) || !got.BaseCurrencyAmount.Equal(wantBase) {
					t.Fatalf("发票表头汇率快照未正确继承: %+v", got)
				}
			})
		}
	})

	t.Run("多汇率合开派生DERIVED加权汇率且不要求日期", func(t *testing.T) {
		fee1, fee2 := uuid.New(), uuid.New()
		bill1 := &FinanceBill{
			ID: uuid.New(), OrganizationID: org, Direction: OrderFeeReceivable, SettlementPartyID: party,
			Currency: "USD", BaseCurrency: "CNY",
			Lines: []*FinanceBillLine{{
				ID: uuid.New(), OrderFeeID: fee1, Active: true, Currency: "USD", BaseCurrency: "CNY",
				TotalAmount: decimal.NewFromInt(100), ExchangeRate: decimal.RequireFromString("7.2"),
				ExchangeRateSource: ExchangeRateSourceWeekly, ExchangeRateDate: "2026-09-10", ExchangeRateSettingID: &settingA,
				BaseCurrencyAmount: decimal.NewFromInt(720),
			}},
		}
		bill2 := &FinanceBill{
			ID: uuid.New(), OrganizationID: org, Direction: OrderFeeReceivable, SettlementPartyID: party,
			Currency: "USD", BaseCurrency: "CNY",
			Lines: []*FinanceBillLine{{
				ID: uuid.New(), OrderFeeID: fee2, Active: true, Currency: "USD", BaseCurrency: "CNY",
				TotalAmount: decimal.NewFromInt(50), ExchangeRate: decimal.RequireFromString("7.0"),
				ExchangeRateSource: ExchangeRateSourceWeekly, ExchangeRateDate: "2026-09-17", ExchangeRateSettingID: &settingB,
				BaseCurrencyAmount: decimal.NewFromInt(350),
			}},
		}
		input := FinanceInvoiceRegistrationInput{
			InvoiceProfileID: profileID, InvoiceType: FinanceInvoiceDigitalNormal,
			TaxInvoiceNo: "INV-DERIVED", InvoiceDate: "2026-11-28", TotalAmount: decimal.NewFromInt(150),
			Allocations: []FinanceInvoiceAllocationInput{
				{BillID: bill1.ID, ExpectedVersion: 1, Amount: decimal.NewFromInt(100), Fees: []FinanceInvoiceFeeInput{{OrderFeeID: fee1, Amount: decimal.NewFromInt(100), TaxAmount: decimal.Zero}}},
				{BillID: bill2.ID, ExpectedVersion: 1, Amount: decimal.NewFromInt(50), Fees: []FinanceInvoiceFeeInput{{OrderFeeID: fee2, Amount: decimal.NewFromInt(50), TaxAmount: decimal.Zero}}},
			},
		}
		invoices, err := uc.buildRegistrationInvoices(context.Background(), org, []FinanceInvoiceRegistrationInput{input}, &FinanceInvoiceRegistrationBalances{Bills: []*FinanceBill{bill1, bill2}}, nil)
		if err != nil {
			t.Fatalf("多汇率合开失败: %v", err)
		}
		got := invoices[0]
		wantBase := decimal.NewFromInt(1070)
		wantWeighted := wantBase.Div(decimal.NewFromInt(150)).RoundBank(4)
		if *got.ExchangeRateSource != ExchangeRateSourceDerived || !got.ExchangeRate.Equal(wantWeighted) ||
			!got.BaseCurrencyAmount.Equal(wantBase) || got.ExchangeRateDate != nil || got.ExchangeRateSettingID != nil {
			t.Fatalf("多汇率派生错误: rate=%v source=%v date=%v setting=%v base=%v",
				got.ExchangeRate, got.ExchangeRateSource, got.ExchangeRateDate, got.ExchangeRateSettingID, got.BaseCurrencyAmount)
		}
	})
}

func TestInvoiceRevisionUsesEachOriginalProfileSnapshot(t *testing.T) {
	org, party, profileID := uuid.New(), uuid.New(), uuid.New()
	rate := decimal.Zero
	makeBill := func() *FinanceBill {
		return &FinanceBill{
			ID: uuid.New(), OrganizationID: org, Direction: OrderFeeReceivable, SettlementPartyID: party,
			Currency: "CNY", BaseCurrency: "CNY",
			Lines: []*FinanceBillLine{{
				ID: uuid.New(), OrderFeeID: uuid.New(), Active: true, Currency: "CNY", BaseCurrency: "CNY",
				TotalAmount: decimal.NewFromInt(100), ExchangeRate: decimal.NewFromInt(1),
				ExchangeRateSource: ExchangeRateSourceSystem, ExchangeRateDate: "2026-11-14",
				BaseCurrencyAmount: decimal.NewFromInt(100),
			}},
		}
	}
	first, second, third := makeBill(), makeBill(), makeBill()
	second.Lines[0].TaxRate = &rate
	makeRecord := func(b *FinanceBill, no string) FinanceInvoiceRegistrationInput {
		return FinanceInvoiceRegistrationInput{InvoiceProfileID: profileID, InvoiceType: FinanceInvoiceDigitalNormal, TaxInvoiceNo: no, InvoiceDate: "2026-11-14", TotalAmount: decimal.NewFromInt(10), Allocations: []FinanceInvoiceAllocationInput{{BillID: b.ID, ExpectedVersion: 1, Amount: decimal.NewFromInt(10), Fees: []FinanceInvoiceFeeInput{{OrderFeeID: b.Lines[0].OrderFeeID, Amount: decimal.NewFromInt(10), TaxAmount: decimal.NewFromInt(2)}}}}}
	}
	old1 := &FinanceInvoice{InvoiceProfileID: &profileID, InvoiceTitle: "早期原抬头", TaxpayerIdentificationNo: "OLD-1", RecordNo: "OLD-REC-1"}
	old2 := &FinanceInvoice{InvoiceProfileID: &profileID, InvoiceTitle: "后期原抬头", TaxpayerIdentificationNo: "OLD-2", RegisteredAddress: "原地址", RegisteredPhone: "原电话", BankName: "原银行", BankAccount: "原账号", RecordNo: "OLD-REC-2"}
	repo := &invoiceRegistrationProfileStub{profile: &PartnerInvoiceProfile{ID: profileID, InvoiceTitle: "当前主档抬头", TaxpayerIdentificationNo: "NEW-TAX", Enabled: true}}
	rates := &invoiceForbiddenRateRepoStub{exchangeRateRepoStub: exchangeRateRepoStub{rateContext: &ExchangeRateContext{OwnerOrganizationID: org, BaseCurrency: "CNY"}}}
	uc := NewFinanceInvoiceUsecase(repo, NewOrderConfigUsecase(orderConfigNumberStub{}), NewExchangeRateUsecase(rates, nil), nil)
	records := []FinanceInvoiceRegistrationInput{makeRecord(first, "N1"), makeRecord(second, "N2"), makeRecord(third, "N3")}
	invoices, err := uc.buildRegistrationInvoices(context.Background(), org, records, &FinanceInvoiceRegistrationBalances{Bills: []*FinanceBill{first, second, third}}, []*FinanceInvoice{old1, old2, nil})
	if err != nil {
		t.Fatal(err)
	}
	if invoices[0].InvoiceTitle != "早期原抬头" || invoices[1].InvoiceTitle != "后期原抬头" || invoices[2].InvoiceTitle != "当前主档抬头" || invoices[0].RecordNo != old1.RecordNo || invoices[1].RecordNo != old2.RecordNo {
		t.Fatalf("同profile各票原快照/新增主档不可相互替代: %+v", invoices)
	}
	if invoices[0].Links[0].Fees[0].SourceTaxRate != nil || invoices[0].Lines[0].TaxRate != nil || invoices[1].Links[0].Fees[0].SourceTaxRate == nil || !invoices[1].Links[0].Fees[0].SourceTaxRate.IsZero() {
		t.Fatal("来源未设与显式零税率应分别保留")
	}
	records[0].InvoiceType = FinanceInvoiceDigitalSpecial
	if _, err = uc.buildRegistrationInvoices(context.Background(), org, records, &FinanceInvoiceRegistrationBalances{Bills: []*FinanceBill{first, second, third}}, []*FinanceInvoice{old1, old2, nil}); !errors.Is(err, ErrFinanceInvoiceProfileRequired) {
		t.Fatalf("普通改专票须按该票原快照检查完整性，不得使用另一票快照: %v", err)
	}
	for _, special := range []FinanceInvoiceType{FinanceInvoicePaperSpecial, FinanceInvoiceElectronicSpecial} {
		records[0].InvoiceType = special
		if _, err = uc.buildRegistrationInvoices(context.Background(), org, records, &FinanceInvoiceRegistrationBalances{Bills: []*FinanceBill{first, second, third}}, []*FinanceInvoice{old1, old2, nil}); !errors.Is(err, ErrFinanceInvoiceProfileRequired) {
			t.Fatalf("%s 属专票类，须要求抬头开户资料齐全: %v", special, err)
		}
	}
	records[0].InvoiceType = FinanceInvoicePaperNormal
	if _, err = uc.buildRegistrationInvoices(context.Background(), org, records, &FinanceInvoiceRegistrationBalances{Bills: []*FinanceBill{first, second, third}}, []*FinanceInvoice{old1, old2, nil}); err != nil {
		t.Fatalf("纸质普票不要求开户资料: %v", err)
	}
}
