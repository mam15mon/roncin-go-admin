package data

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	financebillent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financebill"
	financenettingent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financenetting"
	financenettingallocationent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financenettingallocation"
	numberruleent "github.com/roncin/roncin-go-admin/server/internal/data/ent/numberrule"
	orderfeeent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfee"
	"github.com/shopspring/decimal"
)

type nettingPostgresFixture struct {
	*financeBillPostgresFixture
	receivableBillID uuid.UUID
	payableBillID    uuid.UUID
	actorUserID      uuid.UUID
}

func newNettingPostgresFixture(t *testing.T, data *Data) *nettingPostgresFixture {
	t.Helper()
	base := newFinanceBillPostgresFixture(t, data)
	fixture := &nettingPostgresFixture{financeBillPostgresFixture: base}
	t.Cleanup(fixture.cleanupNetting)
	ctx := context.Background()

	// 确认/反转写入 confirmed_by 等外键，操作者必须是真实用户。
	actor, err := data.db.User.Create().SetDisplayName("对冲集成测试用户-" + base.suffix).Save(ctx)
	if err != nil {
		t.Fatalf("创建对冲操作用户: %v", err)
	}
	fixture.actorUserID = actor.ID
	if _, err := data.db.NumberRule.Create().SetOrganizationID(fixture.organizationID).SetDocumentType(numberruleent.DocumentTypeNetting).SetPrefix("NT-").SetDateFormat(numberruleent.DateFormatNone).SetSequenceLength(4).SetResetPolicy(numberruleent.ResetPolicyNever).SetEnabled(true).Save(ctx); err != nil {
		t.Fatalf("创建测试对冲编号规则: %v", err)
	}

	receivableCreate := data.db.FinanceBill.Create().SetCreatedBy(fixture.actorID).SetOrganizationID(fixture.organizationID).SetBillNo("BILL-NTR-" + fixture.suffix).SetIdempotencyKey("bill-netting-receivable-" + fixture.suffix).SetDirection(financebillent.DirectionRECEIVABLE).SetSettlementPartyID(fixture.partnerID).SetSettlementPartyName("账单事务测试客户-" + fixture.suffix).SetCurrency("CNY").SetBaseCurrency("CNY").SetExchangeRate("1.00000000").SetExchangeRateSource(financebillent.ExchangeRateSourceSYSTEM).SetExchangeRateDate(financeBillIntegrationDate).SetTotalAmount("100.00000000").SetNetAmount("100.00000000").SetTaxAmount("0.00000000").SetBaseCurrencyAmount("100.00000000").SetFeeCount(1).SetBillDate(financeBillIntegrationDate).SetVersion(1)
	receivable, err := withTestFinanceBillSettlementAccountSnapshot(receivableCreate, fixture.accountID, "CNY").Save(ctx)
	if err != nil {
		t.Fatalf("创建测试应收账单: %v", err)
	}
	fixture.receivableBillID = receivable.ID

	payableCreate := data.db.FinanceBill.Create().SetCreatedBy(fixture.actorID).SetOrganizationID(fixture.organizationID).SetBillNo("BILL-NTP-" + fixture.suffix).SetIdempotencyKey("bill-netting-payable-" + fixture.suffix).SetDirection(financebillent.DirectionPAYABLE).SetSettlementPartyID(fixture.partnerID).SetSettlementPartyName("账单事务测试客户-" + fixture.suffix).SetCurrency("CNY").SetBaseCurrency("CNY").SetExchangeRate("1.00000000").SetExchangeRateSource(financebillent.ExchangeRateSourceSYSTEM).SetExchangeRateDate(financeBillIntegrationDate).SetTotalAmount("60.00000000").SetNetAmount("60.00000000").SetTaxAmount("0.00000000").SetBaseCurrencyAmount("60.00000000").SetFeeCount(1).SetBillDate(financeBillIntegrationDate).SetVersion(1)
	payable, err := withTestFinanceBillSettlementAccountSnapshot(payableCreate, fixture.accountID, "CNY").Save(ctx)
	if err != nil {
		t.Fatalf("创建测试应付账单: %v", err)
	}
	fixture.payableBillID = payable.ID
	for _, row := range []struct {
		id        uuid.UUID
		amount    string
		direction orderfeeent.Direction
	}{{receivable.ID, "100", orderfeeent.DirectionRECEIVABLE}, {payable.ID, "60", orderfeeent.DirectionPAYABLE}} {
		feeID := fixture.createUnbilledFee("netting-line-" + row.id.String())
		fee, err := data.db.OrderFee.UpdateOneID(feeID).SetDirection(row.direction).SetUnitPrice(row.amount).SetTotalAmount(row.amount).SetNetAmount(row.amount).SetBaseCurrencyAmount(row.amount).Save(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := data.db.FinanceBillLine.Create().SetBillID(row.id).SetOrderFeeID(fee.ID).SetOrderID(fee.OrderID).SetOrderNo("SE" + fixture.suffix).SetFeeCode(fee.FeeCode).SetFeeName(fee.FeeName).SetQuantity("1").SetUnitPrice(row.amount).SetTotalAmount(row.amount).SetNetAmount(row.amount).SetTaxAmount("0").SetTaxRate("0").SetCurrency("CNY").SetExchangeRate("1").SetBaseCurrency("CNY").SetBaseCurrencyAmount(row.amount).SetActive(true).Save(ctx); err != nil {
			t.Fatal(err)
		}
	}
	return fixture
}

func (f *nettingPostgresFixture) billBalance(t *testing.T, billID uuid.UUID) (netted, unverified decimal.Decimal) {
	t.Helper()
	bill, err := NewFinanceBillRepo(f.data).Get(context.Background(), []uuid.UUID{f.organizationID}, billID)
	if err != nil {
		t.Fatalf("读取账单余额: %v", err)
	}
	return bill.NettedAmount, bill.UnverifiedAmount
}

func (f *nettingPostgresFixture) requireNettingCount(t *testing.T, want int) {
	t.Helper()
	count, err := f.data.db.FinanceNetting.Query().Where(financenettingent.OrganizationIDEQ(f.organizationID)).Count(context.Background())
	if err != nil || count != want {
		t.Fatalf("对冲单数量 = %d，期望 %d，error=%v", count, want, err)
	}
}

func (f *nettingPostgresFixture) cleanupNetting() {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if _, err := f.data.db.FinanceNettingAllocation.Delete().Where(financenettingallocationent.HasNettingWith(financenettingent.OrganizationIDEQ(f.organizationID))).Exec(ctx); err != nil {
		f.t.Errorf("清理测试对冲分摊: %v", err)
	}
	if _, err := f.data.db.FinanceNetting.Delete().Where(financenettingent.OrganizationIDEQ(f.organizationID)).Exec(ctx); err != nil {
		f.t.Errorf("清理测试对冲单: %v", err)
	}
	if f.actorUserID != uuid.Nil {
		if err := f.data.db.User.DeleteOneID(f.actorUserID).Exec(ctx); err != nil {
			f.t.Errorf("清理对冲操作用户: %v", err)
		}
	}
}

// createNetting 直接写入一张生效对冲（应收 100 与应付 60 抵销 60），供依赖对冲事实的测试使用；
// 正式写入只走批量对冲建账。
func (f *nettingPostgresFixture) createNetting(t *testing.T, key string) *biz.FinanceNetting {
	t.Helper()
	ctx := context.Background()
	no := "NT-" + key + "-" + f.suffix
	netting, err := f.data.db.FinanceNetting.Create().SetOrganizationID(f.organizationID).SetNettingNo(no).
		SetIdempotencyKey("netting-" + key + "-" + f.suffix).SetRequestHash("test").SetEffectiveAt(time.Now()).
		SetSettlementPartyID(f.partnerID).SetSettlementPartyName("账单事务测试客户-" + f.suffix).
		SetCurrency("CNY").SetAmount("60").SetBaseCurrency("CNY").SetBaseCurrencyAmount("60").
		SetPayableBaseAmount("60").SetExchangeGainLoss("0").Save(ctx)
	if err != nil {
		t.Fatalf("写入测试对冲: %v", err)
	}
	for _, row := range []struct {
		billID    uuid.UUID
		billNo    string
		direction financenettingallocationent.Direction
	}{{f.receivableBillID, "BILL-NTR-" + f.suffix, financenettingallocationent.DirectionRECEIVABLE}, {f.payableBillID, "BILL-NTP-" + f.suffix, financenettingallocationent.DirectionPAYABLE}} {
		if _, err := f.data.db.FinanceNettingAllocation.Create().SetNettingID(netting.ID).SetBillID(row.billID).SetBillNo(row.billNo).SetDirection(row.direction).SetAmount("60").SetBaseCurrencyAmount("60").Save(ctx); err != nil {
			t.Fatalf("写入测试对冲分摊: %v", err)
		}
	}
	return &biz.FinanceNetting{ID: netting.ID, NettingNo: netting.NettingNo, Version: netting.Version}
}
