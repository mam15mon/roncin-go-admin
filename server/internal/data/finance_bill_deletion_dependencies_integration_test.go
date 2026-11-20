package data

import (
	"context"
	"strings"
	"testing"

	kratoserrors "github.com/go-kratos/kratos/v3/errors"
	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/access"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	billent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financebill"
	lineent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financebillline"
	cashent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecashflow"
	invoiceent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeinvoice"
	invoicebillent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeinvoicebill"
	invoiceexemptionent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeinvoiceexemption"
	invoicefeeallocent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeinvoicefeeallocation"
	nettingent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financenetting"
	nettingallocent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financenettingallocation"
	verificationent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeverification"
	verificationallocent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeverificationallocation"
	numberent "github.com/roncin/roncin-go-admin/server/internal/data/ent/numberrule"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfee"
)

func requireBillDeletionProjection(t *testing.T, data *Data, bill *ent.FinanceBill, want bool) {
	t.Helper()
	ctx := context.Background()
	scope := []uuid.UUID{bill.OrganizationID}
	repo := NewFinanceBillRepo(data)
	detail, err := repo.Get(ctx, scope, bill.ID)
	if err != nil || detail.CanDelete != want {
		t.Fatalf("账单详情删除资格应为 %t: %+v / %v", want, detail, err)
	}
	result, err := repo.List(ctx, scope, biz.FinanceBillFilter{Page: 1, PageSize: 20, Keyword: bill.BillNo})
	if err != nil || len(result.Items) != 1 || result.Items[0].ID != bill.ID || result.Items[0].CanDelete != want {
		t.Fatalf("账单列表删除资格应为 %t: %+v / %v", want, result, err)
	}
}

// requireBlockedBillDeletion 验证具体回退指引与失败零写入，而非只检查状态错误码。
func requireBlockedBillDeletion(t *testing.T, data *Data, bill *ent.FinanceBill, actorID uuid.UUID, documentNo, action, permission string) {
	t.Helper()
	requireBillDeletionProjection(t, data, bill, false)
	ctx := context.Background()
	detail, err := NewFinanceBillRepo(data).Get(ctx, []uuid.UUID{bill.OrganizationID}, bill.ID)
	if err != nil || !strings.Contains(detail.DeleteBlockedReason, documentNo) || !strings.Contains(detail.DeleteBlockedReason, action) {
		t.Fatalf("不可删除原因未指明需回退的单据: %q %v", detail.DeleteBlockedReason, err)
	}
	_, err = NewFinanceBillRepo(data).Delete(ctx, []uuid.UUID{bill.OrganizationID}, bill.ID, actorID, bill.Version, &biz.AuditEvent{Action: "finance.bill.delete", Result: "success"})
	problem := kratoserrors.FromError(err)
	if err == nil || problem.Reason != "FINANCE_BILL_DELETION_BLOCKED" || !strings.Contains(problem.Message, documentNo) || !strings.Contains(problem.Message, action) || !strings.Contains(problem.Message, bill.BillNo) || !strings.Contains(problem.Message, "整张") {
		t.Fatalf("缺少实际依赖及回退指引: %v", err)
	}
	if problem.Metadata["rollback_scope"] != "WHOLE_BILL" || !strings.Contains(problem.Metadata["required_permissions"], permission) || problem.Metadata["dependencies"] == "" {
		t.Fatalf("缺少影响范围或权限: %+v", problem.Metadata)
	}
	latest, err := data.db.FinanceBill.Get(ctx, bill.ID)
	if err != nil || latest.Status != bill.Status || latest.Version != bill.Version {
		t.Fatalf("阻断后账单发生变化: %+v %v", latest, err)
	}
	count, err := data.db.FinanceBillLine.Query().Where(lineent.BillIDEQ(bill.ID), lineent.ActiveEQ(true)).Count(ctx)
	if err != nil || count != bill.FeeCount {
		t.Fatalf("阻断后费用关联变化: %d %v", count, err)
	}
}

// deleteReleasedBillForTest 删除已回退全部依赖的账单：账单、账单行及指向它的已失效发票、
// 免票、核销、对冲关联全部物理消失，发票、核销单、对冲单本身保留。
func deleteReleasedBillForTest(t *testing.T, data *Data, organizationID, billID, actorID uuid.UUID) {
	t.Helper()
	ctx := context.Background()
	bill, err := data.db.FinanceBill.Get(ctx, billID)
	if err != nil {
		t.Fatal(err)
	}
	requireBillDeletionProjection(t, data, bill, true)
	if detail, err := NewFinanceBillRepo(data).Get(ctx, []uuid.UUID{organizationID}, billID); err != nil || detail.DeleteBlockedReason != "" {
		t.Fatalf("可删除账单不应有阻断原因: %q %v", detail.DeleteBlockedReason, err)
	}
	invoiceLinks := data.db.FinanceInvoiceBill.Query().Where(invoicebillent.BillIDEQ(billID)).AllX(ctx)
	verificationLinks := data.db.FinanceVerificationAllocation.Query().Where(verificationallocent.BillIDEQ(billID)).AllX(ctx)
	nettingLinks := data.db.FinanceNettingAllocation.Query().Where(nettingallocent.BillIDEQ(billID)).AllX(ctx)
	lineIDs := data.db.FinanceBillLine.Query().Where(lineent.BillIDEQ(billID)).IDsX(ctx)

	released, err := NewFinanceBillRepo(data).Delete(ctx, []uuid.UUID{organizationID}, billID, actorID, bill.Version, &biz.AuditEvent{Action: "finance.bill.delete", Result: "success"})
	if err != nil || released != bill.FeeCount {
		t.Fatalf("完成回退后删除账单失败: released=%d %v", released, err)
	}
	if data.db.FinanceBill.Query().Where(billent.IDEQ(billID)).ExistX(ctx) ||
		data.db.FinanceBillLine.Query().Where(lineent.BillIDEQ(billID)).ExistX(ctx) ||
		data.db.FinanceInvoiceBill.Query().Where(invoicebillent.BillIDEQ(billID)).ExistX(ctx) ||
		data.db.FinanceInvoiceFeeAllocation.Query().Where(invoicefeeallocent.BillLineIDIn(lineIDs...)).ExistX(ctx) ||
		data.db.FinanceInvoiceExemption.Query().Where(invoiceexemptionent.BillIDEQ(billID)).ExistX(ctx) ||
		data.db.FinanceVerificationAllocation.Query().Where(verificationallocent.BillIDEQ(billID)).ExistX(ctx) ||
		data.db.FinanceNettingAllocation.Query().Where(nettingallocent.BillIDEQ(billID)).ExistX(ctx) {
		t.Fatal("删除后仍残留账单或指向账单的关联行")
	}
	for _, link := range invoiceLinks {
		if !data.db.FinanceInvoice.Query().Where(invoiceent.IDEQ(link.InvoiceID)).ExistX(ctx) {
			t.Fatalf("删除账单不得删除发票 %s", link.InvoiceID)
		}
	}
	for _, link := range verificationLinks {
		if !data.db.FinanceVerification.Query().Where(verificationent.IDEQ(link.VerificationID)).ExistX(ctx) {
			t.Fatalf("删除账单不得删除核销单 %s", link.VerificationID)
		}
	}
	for _, link := range nettingLinks {
		if !data.db.FinanceNetting.Query().Where(nettingent.IDEQ(link.NettingID)).ExistX(ctx) {
			t.Fatalf("删除账单不得删除对冲单 %s", link.NettingID)
		}
	}
}

func TestFinanceBillDeletionDependenciesPostgres(t *testing.T) {
	data, cleanup := getIntegrationData(t)
	defer cleanup()
	ctx := context.Background()

	t.Run("已被更正替代的来源费用阻止删除", func(t *testing.T) {
		f := newFinanceInvoicePostgresFixture(t, data)
		original := correctionFinanceFee(t, f, "original", "100", nil, nil, orderfee.EconomicEffectINCREASE)
		bill := correctionFinanceBill(t, f, "protected-rollback", billent.PurposeNORMAL, original)
		requireBillDeletionProjection(t, data, bill, true)
		correctionFinanceApprove(t, f, original)
		requireBillDeletionProjection(t, data, bill, false)
		detail, err := NewFinanceBillRepo(data).Get(context.Background(), []uuid.UUID{bill.OrganizationID}, bill.ID)
		if err != nil || detail.DeleteBlockedReason != "账单费用已被更正替代，不能删除" {
			t.Fatalf("更正替代的不可删除原因 = %q %v", detail.DeleteBlockedReason, err)
		}
	})

	// 草稿开票已退役：改为当前直登记的部分作废、足额红冲两个相邻回退路径。
	for _, tc := range []struct {
		name, amount string
		cancel       bool
	}{{"部分登记后作废释放", "30", true}, {"足额登记后红冲释放", "100", false}} {
		t.Run(tc.name, func(t *testing.T) {
			f := newRegistrationFixture(t, data)
			bill := f.createConfirmedBill("rollback-registration")
			invoices, err := f.register("rollback-registration", f.record(bill, "TAX-"+f.suffix, tc.amount, "0"))
			if err != nil {
				t.Fatal(err)
			}
			invoice := invoices[0]
			bill = data.db.FinanceBill.GetX(ctx, bill.ID)
			requireBlockedBillDeletion(t, data, bill, f.actorID, invoice.RecordNo, "处理关联发票", access.FinanceInvoiceUpdate)
			repo := NewFinanceInvoiceRepo(data)
			if tc.cancel {
				_, err = repo.Cancel(ctx, f.organizationID, invoice.ID, f.actorID, invoice.Version, "作废关联登记", financeInvoiceTestAudit("finance.invoice.cancel", f.organizationID, f.actorID, invoice.ID))
			} else {
				_, err = repo.RedFlush(ctx, f.organizationID, invoice.ID, f.actorID, invoice.Version, "RED-"+f.suffix, financeInvoiceIntegrationDate, "红冲关联登记", financeInvoiceTestAudit("finance.invoice.red_flush", f.organizationID, f.actorID, invoice.ID))
			}
			if err != nil {
				t.Fatal(err)
			}
			// 票据与逐费用分配仍保留，只有活动性释放，才能继续整账取消。
			original, err := repo.Get(ctx, f.organizationID, invoice.ID)
			if err != nil {
				t.Fatal(err)
			}
			if len(original.Links) != 1 || original.Links[0].Active || len(original.Links[0].Fees) != 1 || !original.TotalAmount.Equal(invoice.TotalAmount) || !original.Links[0].Amount.Equal(invoice.TotalAmount) {
				t.Fatalf("反向操作不得删除或重算原始分配: %+v", original)
			}
			deleteReleasedBillForTest(t, data, f.organizationID, bill.ID, f.actorID)
		})
	}

	t.Run("核销", func(t *testing.T) {
		f := newFinanceInvoicePostgresFixture(t, data)
		if _, err := data.db.NumberRule.Create().SetOrganizationID(f.organizationID).SetDocumentType(numberent.DocumentTypeWriteOff).SetPrefix("WO").SetDateFormat(numberent.DateFormatNone).SetSequenceLength(4).SetResetPolicy(numberent.ResetPolicyNever).SetEnabled(true).Save(ctx); err != nil {
			t.Fatal(err)
		}
		bill := f.createConfirmedBill("rollback-verification")
		invoiceUC := biz.NewFinanceInvoiceUsecase(NewFinanceInvoiceRepo(data), nil, nil, data)
		scope := []uuid.UUID{f.organizationID}
		if err := invoiceUC.SetBillInvoiceExemption(ctx, scope, f.actorID, bill.ID, bill.Version, "允许核销的测试免票", false); err != nil {
			t.Fatal(err)
		}
		cash := correctionFinanceCash(t, f, "cash-"+f.suffix, "40", cashent.DirectionRECEIVABLE)
		verification, err := correctionFinanceVerification(t, f, cash, bill, "40")
		if err != nil {
			t.Fatal(err)
		}
		bill = data.db.FinanceBill.GetX(ctx, bill.ID)
		if err := invoiceUC.SetBillInvoiceExemption(ctx, scope, f.actorID, bill.ID, bill.Version, "单独核对核销依赖", true); err != nil {
			t.Fatal(err)
		}
		bill, err = data.db.FinanceBill.Get(ctx, bill.ID)
		if err != nil {
			t.Fatal(err)
		}
		requireBlockedBillDeletion(t, data, bill, f.actorID, verification.VerificationNo, "删除核销", access.FinanceVerificationDelete)
		cashRepo := NewFinanceCashflowRepo(data)
		if flow, err := cashRepo.Get(ctx, f.organizationID, cash.ID); err != nil || flow.DeleteBlockedReason != "请先删除核销 "+verification.VerificationNo+"，再删除流水" {
			t.Fatalf("流水不能删除原因 = %q %v", flow.DeleteBlockedReason, err)
		}
		if err = NewVerificationRepo(data).Delete(ctx, f.organizationID, verification.ID, f.actorID, verification.Version, &biz.AuditEvent{Action: "finance.verification.delete", Result: "success"}); err != nil {
			t.Fatal(err)
		}
		if flow, err := cashRepo.Get(ctx, f.organizationID, cash.ID); err != nil || !flow.CanDelete {
			t.Fatalf("删除核销后流水应可删除: %q %v", flow.DeleteBlockedReason, err)
		}
		deleteReleasedBillForTest(t, data, f.organizationID, bill.ID, f.actorID)
		if err := cashRepo.Delete(ctx, []uuid.UUID{f.organizationID}, cash.ID, f.actorID, cash.Version); err != nil {
			t.Fatalf("引用解除后应能删除流水: %v", err)
		}
	})
	t.Run("对冲", func(t *testing.T) {
		f := newNettingPostgresFixture(t, data)
		uc := f.newUsecase()
		netting, err := uc.Create(ctx, f.organizationID, f.actorUserID, f.input("rollback-dependency"))
		if err != nil {
			t.Fatal(err)
		}
		bill := data.db.FinanceBill.GetX(ctx, f.receivableBillID)
		requireBlockedBillDeletion(t, data, bill, f.actorUserID, netting.NettingNo, "删除对冲", access.FinanceNettingDelete)
		if err := NewFinanceNettingRepo(data).Delete(ctx, []uuid.UUID{f.organizationID}, f.actorUserID, netting.ID, netting.Version); err != nil {
			t.Fatal(err)
		}
		deleteReleasedBillForTest(t, data, f.organizationID, bill.ID, f.actorUserID)
	})
}
