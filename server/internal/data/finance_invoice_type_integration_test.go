package data

import (
	"context"
	"errors"
	"fmt"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
)

func TestFinanceInvoiceTypeRegistrationAndRevisionPostgres(t *testing.T) {
	d, cleanup := getIntegrationData(t)
	defer cleanup()
	ctx := context.Background()
	f := newRegistrationFixture(t, d)
	types := []biz.FinanceInvoiceType{
		biz.FinanceInvoiceDigitalNormal, biz.FinanceInvoiceDigitalSpecial,
		biz.FinanceInvoicePaperNormal, biz.FinanceInvoicePaperSpecial,
		biz.FinanceInvoiceElectronicNormal, biz.FinanceInvoiceElectronicSpecial,
	}
	for index, kind := range types {
		t.Run(string(kind), func(t *testing.T) {
			bill := f.createConfirmedBill(fmt.Sprintf("type-%d", index))
			record := f.record(bill, "TYPE-"+string(kind), "40", "4")
			record.InvoiceType = kind
			if kind.Special() {
				f.profile = d.db.PartnerInvoiceProfile.UpdateOneID(f.profile.ID).SetRegisteredAddress("").SetRegisteredPhone("").SetBankName("").SetBankAccount("").SaveX(ctx)
				if _, err := f.register("incomplete-"+string(kind), record); !errors.Is(err, biz.ErrFinanceInvoiceProfileRequired) {
					t.Fatalf("三类专票均须拒绝不完整抬头: %v", err)
				}
				if d.db.FinanceBill.GetX(ctx, bill.ID).Version != bill.Version {
					t.Fatal("拒绝专票不能消耗账单版本")
				}
			}
			f.profile = d.db.PartnerInvoiceProfile.UpdateOneID(f.profile.ID).SetRegisteredAddress("测试地址").SetRegisteredPhone("01012345678").SetBankName("测试银行").SetBankAccount("12345678").SaveX(ctx)
			created, err := f.register("type-"+string(kind), record)
			if err != nil || len(created) != 1 || created[0].InvoiceType != kind {
				t.Fatalf("实际登记须保留票种: %+v %v", created, err)
			}
			original := created[0]
			bill = d.db.FinanceBill.GetX(ctx, bill.ID)
			replacement := f.record(bill, "REVISED-"+string(kind), "50", "5")
			replacement.InvoiceType = kind
			revised, err := f.uc.ReviseRegistrations(ctx, []uuid.UUID{f.organizationID}, f.actorID, biz.ReviseFinanceInvoiceRegistrationsInput{
				IdempotencyKey: "revision-type-" + string(kind), Reason: "核对实际票种及票面金额",
				BillVersions: []biz.FinanceInvoiceBillVersion{{BillID: bill.ID, ExpectedVersion: bill.Version}},
				Entries:      []biz.FinanceInvoiceRevisionEntry{{ID: original.ID, ExpectedVersion: original.Version, Registration: &replacement}},
			})
			if err != nil || len(revised) != 1 || revised[0].InvoiceType != kind || len(revised[0].Revisions) != 1 {
				t.Fatalf("实际修订须保留票种和历史: %+v %v", revised, err)
			}
		})
	}
}

func TestFinanceInvoiceTypeDatabaseConstraintsPostgres(t *testing.T) {
	d, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	ctx := t.Context()
	f := newRegistrationFixture(t, d)
	bill := f.createConfirmedBill("type-constraint")
	issued, err := f.register("type-constraint", f.record(bill, "TYPE-CONSTRAINT", "40", "4"))
	if err != nil || len(issued) != 1 {
		t.Fatalf("创建合法票种夹具失败: %v", err)
	}
	for _, check := range []struct {
		query, constraint string
		id                uuid.UUID
	}{
		{"UPDATE finance_invoices SET invoice_type=$1 WHERE id=$2", "finance_invoices_type_check", issued[0].ID},
		{"UPDATE partner_invoice_profiles SET default_invoice_type=$1 WHERE id=$2", "partner_invoice_profile_type_check", f.profile.ID},
	} {
		for _, invalid := range []string{"NORMAL", "SPECIAL"} {
			_, err := d.sqlDB.ExecContext(ctx, check.query, invalid, check.id)
			var pgErr *pgconn.PgError
			if !errors.As(err, &pgErr) || pgErr.Code != "23514" || pgErr.ConstraintName != check.constraint {
				t.Errorf("数据库未通过 %s 拒绝非法票种 %s: %v", check.constraint, invalid, err)
			}
		}
	}
}
