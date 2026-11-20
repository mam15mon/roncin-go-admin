package data

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	bill "github.com/roncin/roncin-go-admin/server/internal/data/ent/financebill"
	cash "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecashflow"
	number "github.com/roncin/roncin-go-admin/server/internal/data/ent/numberrule"
	fee "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfee"
	request "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfeecorrectionrequest"
	"github.com/shopspring/decimal"
)

func correctionFinanceFee(t *testing.T, f *financeInvoicePostgresFixture, key, amount string, source, correction *uuid.UUID, effect fee.EconomicEffect) *ent.OrderFee {
	t.Helper()
	builder := f.data.db.OrderFee.Create().SetOrderID(f.orderID).SetIdempotencyKey(key).SetDirection(fee.DirectionRECEIVABLE).SetEconomicEffect(effect).SetFeeCode(key).SetFeeName(key).SetSettlementPartyID(f.partnerID).SetBillingUnit("票").SetQuantity("1").SetUnitPrice(amount).SetTotalAmount(amount).SetNetAmount(amount).SetTaxAmount("0").SetTaxRate("0").SetCurrency("CNY").SetExchangeRate("1").SetExchangeRateSource(fee.ExchangeRateSourceSYSTEM).SetExchangeRateDate(financeInvoiceIntegrationDate).SetBaseCurrency("CNY").SetBaseCurrencyAmount(amount).SetNillableSourceFeeID(source).SetNillableCorrectionRequestID(correction)
	result, err := builder.Save(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	return result
}
// correctionFinanceBill 直接写入一张应收账单及其明细，供结算、开票类集成测试造数。
func correctionFinanceBill(t *testing.T, f *financeInvoicePostgresFixture, key string, rows ...*ent.OrderFee) *ent.FinanceBill {
	t.Helper()
	ctx := context.Background()
	total := decimal.Zero
	for _, r := range rows {
		total = total.Add(decimal.RequireFromString(r.TotalAmount))
	}
	builder := f.data.db.FinanceBill.Create().SetCreatedBy(f.actorID).SetOrganizationID(f.organizationID).SetBillNo(key).SetIdempotencyKey(key).SetDirection(bill.DirectionRECEIVABLE).SetSettlementPartyID(f.partnerID).SetSettlementPartyName("测试客户").SetCurrency("CNY").SetBaseCurrency("CNY").SetExchangeRate("1").SetExchangeRateSource(bill.ExchangeRateSourceSYSTEM).SetExchangeRateDate(financeInvoiceIntegrationDate).SetTotalAmount(total.String()).SetNetAmount(total.String()).SetTaxAmount("0").SetBaseCurrencyAmount(total.String()).SetFeeCount(len(rows)).SetBillDate(financeInvoiceIntegrationDate)
	result, err := withTestFinanceBillSettlementAccountSnapshot(builder, uuid.New(), "CNY").Save(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for i, r := range rows {
		id := uuid.New()
		if key == "old" {
			id = uuid.MustParse([]string{"00000000-0000-0000-0000-000000000001", "00000000-0000-0000-0000-000000000002"}[i])
		}
		_, err = f.data.db.FinanceBillLine.Create().SetID(id).SetBillID(result.ID).SetOrderFeeID(r.ID).SetOrderID(r.OrderID).SetOrderNo("SE" + f.suffix).SetFeeCode(r.FeeCode).SetFeeName(r.FeeName).SetQuantity("1").SetUnitPrice(r.UnitPrice).SetTotalAmount(r.TotalAmount).SetNetAmount(r.NetAmount).SetTaxAmount("0").SetTaxRate("0").SetCurrency("CNY").SetExchangeRate("1").SetBaseCurrency("CNY").SetBaseCurrencyAmount(r.TotalAmount).SetActive(true).Save(ctx)
		if err != nil {
			t.Fatal(err)
		}
	}
	return result
}
func correctionFinanceApprove(t *testing.T, f *financeInvoicePostgresFixture, original *ent.OrderFee) *ent.OrderFeeCorrectionRequest {
	t.Helper()
	now := time.Now()
	v := original.Version
	r, err := f.data.db.OrderFeeCorrectionRequest.Create().SetOrganizationID(f.organizationID).SetOrderID(f.orderID).SetOperation(request.OperationREPLACE).SetSourceFeeID(original.ID).SetSourceFeeVersion(v).SetBeforeSnapshot(json.RawMessage(`{}`)).SetAfterSnapshot(json.RawMessage(`{}`)).SetApprovedFeeReviewEventID(uuid.New()).SetApprovedFeeContentVersion(1).SetApprovedFeeReviewVersion(1).SetReason("金额录错").SetIdempotencyKey(uuid.NewString()).SetRequestFingerprint("test").SetRequestedBy(f.actorID).SetRequestedAt(now).SetStatus(request.StatusAPPROVED).SetDecidedAt(now).SetDecidedBy(f.actorID).Save(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if err = f.data.db.OrderFee.UpdateOne(original).SetSupersededByRequestID(r.ID).Exec(context.Background()); err != nil {
		t.Fatal(err)
	}
	return r
}
func correctionFinanceCash(t *testing.T, f *financeInvoicePostgresFixture, key, amount string, direction cash.Direction) *ent.FinanceCashflow {
	t.Helper()
	r, err := f.data.db.FinanceCashflow.Create().SetOrganizationID(f.organizationID).SetFlowNo(key).SetIdempotencyKey(key).SetDirection(direction).SetSettlementPartyID(f.partnerID).SetSettlementPartyName("客户").SetCurrency("CNY").SetAmount(amount).SetExchangeRate("1").SetExchangeRateSource(cash.ExchangeRateSourceSYSTEM).SetExchangeRateDate(financeInvoiceIntegrationDate).SetBaseCurrency("CNY").SetBaseAmount(amount).SetTransactionDate(financeInvoiceIntegrationDate).SetOurAccount("测试").SetPaymentMethod("银行").Save(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	return r
}
func correctionFinanceVerification(t *testing.T, f *financeInvoicePostgresFixture, c *ent.FinanceCashflow, b *ent.FinanceBill, amount string) (*biz.FinanceVerification, error) {
	t.Helper()
	v := &biz.FinanceVerification{ID: uuid.New(), Direction: biz.OrderFeeDirection(c.Direction), BaseCurrency: "CNY", Currency: "CNY", Amount: decimal.RequireFromString(amount), IdempotencyKey: uuid.NewString(), VerificationDate: financeInvoiceIntegrationDate, Allocations: []*biz.VerificationAllocation{{ID: uuid.New(), CashflowID: c.ID, BillID: b.ID, Amount: decimal.RequireFromString(amount)}}}
	return NewVerificationRepo(f.data).Create(context.Background(), f.organizationID, f.actorID, v, &biz.AuditEvent{Action: "test.verification", Result: "success"})
}

func correctionFinanceInvoice(t *testing.T, f *financeInvoicePostgresFixture, key string, billIDs ...uuid.UUID) (*biz.FinanceInvoice, error) {
	t.Helper()
	ctx := context.Background()
	profiles, err := f.data.db.PartnerInvoiceProfile.Query().All(ctx)
	if err != nil {
		t.Fatal(err)
	}
	var profile *ent.PartnerInvoiceProfile
	for _, p := range profiles {
		if p.PartnerID == f.partnerID {
			profile = p
		}
	}
	if profile == nil {
		profile, err = f.data.db.PartnerInvoiceProfile.Create().SetOrganizationID(f.organizationID).SetPartnerID(f.partnerID).SetInvoiceTitle("测试抬头").SetTaxpayerIdentificationNo("TEST").Save(ctx)
		if err != nil {
			t.Fatal(err)
		}
	}
	bills, err := NewFinanceInvoiceRepo(f.data).LoadBills(ctx, f.organizationID, billIDs)
	if err != nil {
		return nil, err
	}
	rule, err := f.data.db.NumberRule.Query().Where(number.OrganizationIDEQ(f.organizationID), number.DocumentTypeEQ(number.DocumentTypeInvoice)).Exist(ctx)
	if err != nil {
		return nil, err
	}
	if !rule {
		if _, err = f.data.db.NumberRule.Create().SetOrganizationID(f.organizationID).SetDocumentType(number.DocumentTypeInvoice).SetPrefix("IN").SetDateFormat(number.DateFormatNone).SetSequenceLength(6).SetResetPolicy(number.ResetPolicyNever).SetEnabled(true).Save(ctx); err != nil {
			return nil, err
		}
	}
	record := biz.FinanceInvoiceRegistrationInput{InvoiceProfileID: profile.ID, InvoiceType: biz.FinanceInvoiceDigitalNormal, TaxInvoiceNo: key, InvoiceDate: financeInvoiceIntegrationDate}
	for _, b := range bills {
		if len(b.Lines) == 0 {
			return nil, biz.ErrFinanceInvoiceBillInvalid
		}
		allocation := biz.FinanceInvoiceAllocationInput{BillID: b.ID, ExpectedVersion: b.Version, Amount: *b.InvoiceableAmount}
		for _, line := range b.Lines {
			allocation.Fees = append(allocation.Fees, biz.FinanceInvoiceFeeInput{OrderFeeID: line.OrderFeeID, Amount: line.TotalAmount, TaxAmount: line.TaxAmount})
		}
		record.TotalAmount = record.TotalAmount.Add(allocation.Amount)
		record.Allocations = append(record.Allocations, allocation)
	}
	uc := biz.NewFinanceInvoiceUsecase(NewFinanceInvoiceRepo(f.data), biz.NewOrderConfigUsecase(NewOrderConfigRepo(f.data)), biz.NewExchangeRateUsecase(NewExchangeRateRepo(f.data), nil), f.data)
	invoices, err := uc.RegisterScoped(ctx, []uuid.UUID{f.organizationID}, f.actorID, biz.RegisterFinanceInvoicesInput{IdempotencyKey: key, Records: []biz.FinanceInvoiceRegistrationInput{record}})
	if err != nil {
		return nil, err
	}
	return invoices[0], nil
}
