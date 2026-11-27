package data

import (
	"strings"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	financebilllineent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financebillline"
)

func financeBillToBiz(item *ent.FinanceBill) (*biz.FinanceBill, error) {
	totalAmount, err := decimalOf(item.TotalAmount)
	if err != nil {
		return nil, err
	}
	netAmount, err := decimalOf(item.NetAmount)
	if err != nil {
		return nil, err
	}
	taxAmount, err := decimalOf(item.TaxAmount)
	if err != nil {
		return nil, err
	}
	baseAmount, err := decimalOf(item.BaseCurrencyAmount)
	if err != nil {
		return nil, err
	}
	exchangeRate, err := decimalOf(item.ExchangeRate)
	if err != nil {
		return nil, err
	}
	var estimatedRate, estimatedAmount *decimal.Decimal
	if item.EstimatedInvoiceRate != nil {
		value, parseErr := decimalOf(*item.EstimatedInvoiceRate)
		if parseErr != nil {
			return nil, parseErr
		}
		estimatedRate = &value
	}
	if item.EstimatedInvoiceAmount != nil {
		value, parseErr := decimalOf(*item.EstimatedInvoiceAmount)
		if parseErr != nil {
			return nil, parseErr
		}
		estimatedAmount = &value
	}
	exchangeRateDate := ""
	if item.ExchangeRateDate != nil {
		exchangeRateDate = *item.ExchangeRateDate
	}
	result := &biz.FinanceBill{
		ID: item.ID, OrganizationID: item.OrganizationID, BatchID: item.BatchID, BillNo: item.BillNo, IdempotencyKey: item.IdempotencyKey,
		Direction:         biz.OrderFeeDirection(item.Direction),
		SettlementPartyID: item.SettlementPartyID, SettlementPartyName: item.SettlementPartyName, SettlementAccountID: item.SettlementAccountID, SettlementAccountName: item.SettlementAccountName, SettlementAccountHolder: item.SettlementAccountHolder, SettlementBankName: item.SettlementBankName, SettlementBankAccount: item.SettlementBankAccount, SettlementAccountCurrency: item.SettlementAccountCurrency, SettlementSwiftCode: item.SettlementSwiftCode, EstimatedInvoiceCurrency: item.EstimatedInvoiceCurrency, EstimatedInvoiceRate: estimatedRate, EstimatedInvoiceAmount: estimatedAmount,
		Currency: item.Currency, BaseCurrency: item.BaseCurrency, TotalAmount: totalAmount, NetAmount: netAmount, TaxAmount: taxAmount,
		ExchangeRate: exchangeRate, ExchangeRateSource: string(item.ExchangeRateSource), ExchangeRateDate: exchangeRateDate, ExchangeRateSettingID: item.ExchangeRateSettingID,
		BaseCurrencyAmount: baseAmount, FeeCount: item.FeeCount, BillDate: item.BillDate, StatementTitle: item.StatementTitle, PaymentTermsDays: item.PaymentTermsDays, DueDate: item.DueDate, Note: item.Note,
		Version: item.Version, CreatedBy: item.CreatedBy,
		CreatedAt: item.CreatedAt, UpdatedAt: item.UpdatedAt,
		Lines: make([]*biz.FinanceBillLine, 0, len(item.Edges.Lines)),
	}
	if organization, edgeErr := item.Edges.OrganizationOrErr(); edgeErr == nil {
		result.OrganizationName = organization.Name
	}
	if batchItem, edgeErr := item.Edges.BatchOrErr(); edgeErr == nil {
		result.BatchNo = batchItem.BatchNo
	}
	for _, line := range item.Edges.Lines {
		converted, convertErr := financeBillLineToBiz(line)
		if convertErr != nil {
			return nil, convertErr
		}
		result.Lines = append(result.Lines, converted)
	}
	return result, nil
}

func financeBillLineToBiz(item *ent.FinanceBillLine) (*biz.FinanceBillLine, error) {
	quantity, err := decimalOf(item.Quantity)
	if err != nil {
		return nil, err
	}
	unitPrice, err := decimalOf(item.UnitPrice)
	if err != nil {
		return nil, err
	}
	totalAmount, err := decimalOf(item.TotalAmount)
	if err != nil {
		return nil, err
	}
	netAmount, err := decimalOf(item.NetAmount)
	if err != nil {
		return nil, err
	}
	taxAmount, err := decimalOf(item.TaxAmount)
	if err != nil {
		return nil, err
	}
	exchangeRate, err := decimalOf(item.ExchangeRate)
	if err != nil {
		return nil, err
	}
	baseAmount, err := decimalOf(item.BaseCurrencyAmount)
	if err != nil {
		return nil, err
	}
	var taxRate *decimal.Decimal
	if item.TaxRate != nil {
		value, parseErr := decimalOf(*item.TaxRate)
		if parseErr != nil {
			return nil, parseErr
		}
		taxRate = &value
	}
	businessType := ""
	if businessOrder, edgeErr := item.Edges.OrderOrErr(); edgeErr == nil {
		businessType = string(businessOrder.BusinessType)
	}
	exchangeRateSource := ""
	if item.ExchangeRateSource != nil {
		exchangeRateSource = string(*item.ExchangeRateSource)
	}
	exchangeRateDate := ""
	if item.ExchangeRateDate != nil {
		exchangeRateDate = *item.ExchangeRateDate
	}
	return &biz.FinanceBillLine{
		ID: item.ID, BillID: item.BillID, OrderFeeID: item.OrderFeeID, OrderID: item.OrderID, OrderNo: item.OrderNo, BusinessType: businessType,
		FeeCode: item.FeeCode, FeeName: item.FeeName, Quantity: quantity, UnitPrice: unitPrice, TotalAmount: totalAmount, NetAmount: netAmount, TaxAmount: taxAmount, TaxRate: taxRate,
		Currency: item.Currency, ExchangeRate: exchangeRate, ExchangeRateSource: exchangeRateSource, ExchangeRateDate: exchangeRateDate, ExchangeRateSettingID: item.ExchangeRateSettingID,
		BaseCurrency: item.BaseCurrency, BaseCurrencyAmount: baseAmount,
		Active: item.Active, CreatedAt: item.CreatedAt, UpdatedAt: item.UpdatedAt,
	}, nil
}

func financeDecimalString(value *decimal.Decimal, scale int32) *string {
	if value == nil {
		return nil
	}
	formatted := value.StringFixed(scale)
	return &formatted
}

func financeDecimalStringEqual(stored *string, expected *decimal.Decimal, scale int32) bool {
	if stored == nil || expected == nil {
		return stored == nil && expected == nil
	}
	parsed, err := decimal.NewFromString(*stored)
	return err == nil && parsed.StringFixed(scale) == expected.StringFixed(scale)
}

func optionalFinanceRateDate(value string) *string {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return nil
	}
	return &trimmed
}

func optionalFinanceBillLineRateSource(value string) *financebilllineent.ExchangeRateSource {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return nil
	}
	source := financebilllineent.ExchangeRateSource(trimmed)
	return &source
}

func buildFinanceBillLineCreate(lineClient *ent.FinanceBillLineClient, billID uuid.UUID, line *biz.FinanceBillLine) *ent.FinanceBillLineCreate {
	return lineClient.Create().
		SetID(line.ID).SetBillID(billID).SetOrderFeeID(line.OrderFeeID).SetOrderID(line.OrderID).
		SetOrderNo(line.OrderNo).SetFeeCode(line.FeeCode).SetFeeName(line.FeeName).
		SetQuantity(line.Quantity.StringFixed(4)).SetUnitPrice(line.UnitPrice.StringFixed(4)).
		SetTotalAmount(line.TotalAmount.StringFixed(8)).SetNetAmount(line.NetAmount.StringFixed(8)).SetTaxAmount(line.TaxAmount.StringFixed(8)).
		SetNillableTaxRate(financeDecimalString(line.TaxRate, 4)).SetCurrency(line.Currency).
		SetExchangeRate(line.ExchangeRate.StringFixed(8)).
		SetNillableExchangeRateSource(optionalFinanceBillLineRateSource(line.ExchangeRateSource)).
		SetNillableExchangeRateDate(optionalFinanceRateDate(line.ExchangeRateDate)).
		SetNillableExchangeRateSettingID(line.ExchangeRateSettingID).
		SetBaseCurrency(line.BaseCurrency).SetBaseCurrencyAmount(line.BaseCurrencyAmount.StringFixed(8)).
		SetActive(true)
}
