package data

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/numberrule"
	"github.com/roncin/roncin-go-admin/server/internal/platform/migration"
)

func TestFinanceCashflowHalfEvenMigrationPostgres(t *testing.T) {
	d, cleanup := getIntegrationDataBeforeMigration(t, "20261130100000")
	t.Cleanup(cleanup)
	ctx := context.Background()
	f := newVerificationPostgresFixture(t, d)
	if _, err := d.sqlDB.ExecContext(ctx, `UPDATE finance_cashflows SET amount = 100.00005, exchange_rate = 1.0001,
		base_amount = 100.01005001 WHERE id = $1`, f.cashflowID); err != nil {
		t.Fatal(err)
	}
	d.db.FinanceBill.UpdateOneID(f.billID).SetTotalAmount("200").SetNetAmount("200").SetBaseCurrencyAmount("1440").ExecX(ctx)
	d.db.NumberRule.Create().SetOrganizationID(f.organizationID).SetDocumentType(numberrule.DocumentTypeReceiptPayment).
		SetPrefix("CF-").SetDateFormat(numberrule.DateFormatNone).SetSequenceLength(4).SetResetPolicy(numberrule.ResetPolicyNever).SetEnabled(true).SaveX(ctx)
	if err := migration.Apply(ctx, d.sqlDB, filepath.Join("..", "..", "migrations")); err != nil {
		t.Fatal(err)
	}
	var oldBase string
	var legacy bool
	err := d.sqlDB.QueryRowContext(ctx, "SELECT base_amount, legacy_half_away_base_amount FROM finance_cashflows WHERE id = $1", f.cashflowID).Scan(&oldBase, &legacy)
	if err != nil || oldBase != "100.01005001" || !legacy {
		t.Fatalf("旧流水折算事实应原样保留: %s %t %v", oldBase, legacy, err)
	}
	for _, tc := range []struct{ input, expected string }{
		{"100.010050005", "100.01005000"},
		{"-100.010050005", "-100.01005000"},
		{"100.010050015", "100.01005002"},
		{"100.0100500050001", "100.01005001"},
	} {
		var got string
		if err := d.sqlDB.QueryRowContext(ctx, "SELECT finance_round_half_even_8($1::numeric)", tc.input).Scan(&got); err != nil || got != tc.expected {
			t.Fatalf("数据库舍入 %s = %s，期望 %s: %v", tc.input, got, tc.expected, err)
		}
	}
	amount, rate := decimal.RequireFromString("100.00005"), decimal.RequireFromString("1.0001")
	cashUC := biz.NewFinanceCashflowUsecase(NewFinanceCashflowRepo(d), biz.NewExchangeRateUsecase(NewExchangeRateRepo(d), nil))
	input := biz.CreateFinanceCashflowInput{
		Direction: biz.OrderFeeReceivable, SettlementPartyID: f.partnerID, Currency: "USD", Amount: amount, ExchangeRateOverride: &rate,
		TransactionDate: financeBillIntegrationDate, OurAccount: "测试账户", PaymentMethod: "BANK_TRANSFER", IdempotencyKey: "half-even",
	}
	flow, err := cashUC.Create(ctx, f.organizationID, f.actorID, input, true)
	if err != nil || flow.BaseAmount.StringFixed(8) != "100.01005000" {
		t.Fatalf("独立流水中点未落库: %+v %v", flow, err)
	}
	replay, err := cashUC.Create(ctx, f.organizationID, f.actorID, input, true)
	if err != nil || replay.ID != flow.ID {
		t.Fatalf("八位金额幂等重试失败: %+v %v", replay, err)
	}
	if _, err := d.sqlDB.ExecContext(ctx, "UPDATE finance_cashflows SET base_amount = 100.01005001 WHERE id = $1", flow.ID); err == nil {
		t.Fatal("新流水应由数据库拒绝旧的舍入口径")
	}
	in := f.input("half-even-shortfall")
	in.Allocations[0].CashflowID = uuid.Nil
	in.Allocations[0].Amount = amount
	result, err := f.newUsecase(NewVerificationRepo(d), NewExchangeRateRepo(d)).
		CreateWithCashflow(ctx, f.organizationID, f.actorID, in, input, cashUC, true)
	if err != nil || result.CashflowBaseAmount.StringFixed(8) != "100.01005000" {
		t.Fatalf("差额核销中点未落库: %+v %v", result, err)
	}
	stored := d.db.FinanceCashflow.GetX(ctx, result.Allocations[0].CashflowID)
	if stored.BaseAmount != "100.01005000" {
		t.Fatalf("差额流水折本币错误: %s", stored.BaseAmount)
	}
}
