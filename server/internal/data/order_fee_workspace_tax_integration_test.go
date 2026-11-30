package data

import (
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/access"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	feeent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfee"
	correctionent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfeecorrectionrequest"
	permissionent "github.com/roncin/roncin-go-admin/server/internal/data/ent/permission"
	"github.com/shopspring/decimal"
)

func TestOrderFeeReviewCurrentWorkspacePostgres(t *testing.T) {
	f, uc, own, _ := reviewFixture(t)
	p := f.approverPrincipal()
	if _, err := uc.Get(f.ctx, p, own.ID); err != nil {
		t.Fatalf("本公司读取失败: %v", err)
	}
	other := f.data.db.Organization.Create().SetCode("OTHER-" + f.suffix).SetName("另一公司").SetKind("company").SetBaseCurrency("CNY").SetEnabled(true).SaveX(f.ctx)
	membership := f.data.db.Membership.Create().SetUserID(f.approverID).SetOrganizationID(other.ID).SaveX(f.ctx)
	permissions := f.data.db.Role.GetX(f.ctx, f.lockRoleID).QueryPermissions().AllX(f.ctx)
	role := f.data.db.Role.Create().SetOrganizationID(other.ID).SetCode("other_" + f.suffix).SetName("另一公司授权").AddPermissions(permissions...).SaveX(f.ctx)
	f.data.db.RoleAssignment.Create().SetMembershipID(membership.ID).SetRoleID(role.ID).SaveX(f.ctx)
	foreign := f.createOrder("FOREIGN-" + f.suffix)
	f.data.db.Order.UpdateOne(foreign).SetOrganizationID(other.ID).SaveX(f.ctx)
	if _, err := uc.Get(f.ctx, p, foreign.ID); !errors.Is(err, biz.ErrOrderNotFound) {
		t.Fatalf("即使有另一公司权限，也不能在当前公司读另一公司订单: %v", err)
	}
	switched := *p
	switched.Organization.ID = other.ID
	switched.OrganizationNodes = append(switched.OrganizationNodes, biz.OrganizationScopeNode{ID: other.ID, Kind: biz.OrganizationKindCompany})
	if _, err := uc.Get(f.ctx, &switched, foreign.ID); err != nil {
		t.Fatalf("切换实际所属公司后应能读取: %v", err)
	}
	f.data.db.Organization.UpdateOneID(f.organizationID).SetEnabled(false).SaveX(f.ctx)
	if _, err := uc.Get(f.ctx, p, own.ID); !errors.Is(err, biz.ErrFeeReviewForbidden) {
		t.Fatalf("数据库已禁用公司不可使用旧身份继续读取: %v", err)
	}
}

func TestFeeCorrectionTaxRatePermissionPostgres(t *testing.T) {
	f := newFeeSupplementFixture(t)
	uc := newCorrectionTestUsecase(t, f)
	permission := f.data.db.Permission.Query().Where(permissionent.KeyEQ(access.FinanceOrderFeeTaxRateEdit)).OnlyX(f.ctx)
	setPermission := func(enabled bool) {
		t.Helper()
		update := f.data.db.Role.UpdateOneID(f.lockRoleID)
		if enabled {
			update.AddPermissions(permission)
		} else {
			update.RemovePermissions(permission)
		}
		update.SaveX(f.ctx)
	}
	setPermission(false)
	for _, operation := range []string{"ADD", "REPLACE"} {
		t.Run(operation, func(t *testing.T) {
			f.setT(t)
			order := f.createOrder("TAX-CORR-" + operation + "-" + f.suffix)
			f.approveInitialFees(order)
			var source *biz.OrderFee
			if operation == "REPLACE" {
				source = correctionTestSource(t, f, order, biz.OrderFeePayable)
			}
			input := correctionTestInput(f, operation, uuid.NewString(), source, 100)
			thirteen := decimal.NewFromInt(13)
			input.After.TaxRateOverride = &thirteen
			if _, err := uc.Submit(f.ctx, f.approverPrincipal(), f.organizationID, order.ID, input, false); !errors.Is(err, biz.ErrOrderFeeTaxRateForbidden) {
				t.Fatalf("缺专属权限的显式改税提交应拒绝: %v", err)
			}
			count := f.data.db.OrderFeeCorrectionRequest.Query().Where(correctionent.OrderIDEQ(order.ID)).CountX(f.ctx)
			if count != 0 {
				t.Fatalf("拒绝提交不应落申请: %d", count)
			}
			setPermission(true)
			request, err := uc.Submit(f.ctx, f.approverPrincipal(), f.organizationID, order.ID, input, false)
			if err != nil {
				t.Fatal(err)
			}
			preview, err := uc.Preview(f.ctx, f.approverPrincipal(), f.organizationID, order.ID, request.ID, request.Version)
			if err != nil {
				t.Fatal(err)
			}
			before := f.data.db.Order.GetX(f.ctx, order.ID)
			feeCount := f.data.db.OrderFee.Query().Where(feeent.OrderIDEQ(order.ID)).CountX(f.ctx)
			setPermission(false)
			if _, err := uc.Approve(f.ctx, f.approverPrincipal(), f.organizationID, order.ID, request.ID, request.Version, preview.PreviewToken, "核对完毕"); !errors.Is(err, biz.ErrOrderFeeTaxRateForbidden) {
				t.Fatalf("批准事务须即时拒绝撤去改税权限的审核人: %v", err)
			}
			stored := f.data.db.Order.GetX(f.ctx, order.ID)
			pending := f.data.db.OrderFeeCorrectionRequest.GetX(f.ctx, request.ID)
			if stored.FeeContentVersion != before.FeeContentVersion || string(pending.Status) != "PENDING" || f.data.db.OrderFee.Query().Where(feeent.OrderIDEQ(order.ID)).CountX(f.ctx) != feeCount {
				t.Fatal("拒绝批准必须零部分写入")
			}
			setPermission(true)
			approved, err := uc.Approve(f.ctx, f.approverPrincipal(), f.organizationID, order.ID, request.ID, request.Version, preview.PreviewToken, "核对完毕")
			if err != nil {
				t.Fatal(err)
			}
			if approved.After == nil || approved.After.TaxRate == nil || !approved.After.TaxRate.Equal(thirteen) {
				t.Fatal("有权批准后应按显式税率生效")
			}
			setPermission(false)
		})
	}
	f.setT(t)
	// 相同显式税率与完全未提交税率都不要求专属权限。
	for _, explicit := range []bool{true, false} {
		order := f.createOrder("TAX-SAME-" + uuid.NewString())
		f.approveInitialFees(order)
		input := correctionTestInput(f, "ADD", uuid.NewString(), nil, 106)
		input.After.TaxRateOverride = nil
		if explicit {
			six := decimal.NewFromInt(6)
			input.After.TaxRateOverride = &six
		}
		request, err := uc.Submit(f.ctx, f.approverPrincipal(), f.organizationID, order.ID, input, false)
		if err != nil {
			t.Fatalf("相同或未显式税率不要求权限: %v", err)
		}
		approved := approveCorrectionForTest(t, f, uc, order, request)
		if approved.After.TaxRate == nil || !approved.After.TaxRate.Equal(decimal.NewFromInt(6)) {
			t.Fatal("应采用目录税率")
		}
	}
}
