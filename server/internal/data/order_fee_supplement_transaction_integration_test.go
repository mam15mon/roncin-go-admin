package data

import (
	"context"

	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"

	currencyent "github.com/roncin/roncin-go-admin/server/internal/data/ent/currency"

	orderent "github.com/roncin/roncin-go-admin/server/internal/data/ent/order"
	orderfeeent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfee"

	permissionent "github.com/roncin/roncin-go-admin/server/internal/data/ent/permission"
)

// feeSupplementPostgresFixture 锁后费用补录集成测试夹具：CNY 总部组织 + SI 订单
// + 费用设置引用 + 锁资格角色与审批人。测试直接调用 biz 用例与仓储，传输层
// 权限由 server 中间件测试另行覆盖。
type feeSupplementPostgresFixture struct {
	t              *testing.T
	data           *Data
	ctx            context.Context
	organizationID uuid.UUID
	customerID     uuid.UUID
	requesterID    uuid.UUID
	approverID     uuid.UUID
	employeeID     uuid.UUID
	feeSettingID   uuid.UUID
	billingUnitID  uuid.UUID
	lockRoleID     uuid.UUID
	usecase        *biz.OrderFeeSupplementUsecase
	commissionRepo biz.CommissionRepo
	suffix         string
}

func newFeeSupplementFixture(t *testing.T) *feeSupplementPostgresFixture {
	t.Helper()
	if os.Getenv("RONCIN_INTEGRATION_DATABASE_SOURCE") == "" {
		t.Skip("未配置专用 RONCIN_INTEGRATION_DATABASE_SOURCE")
	}
	data, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	ctx := context.Background()
	suffix := strings.ReplaceAll(uuid.NewString(), "-", "")[:10]

	org, err := data.db.Organization.Create().
		SetCode("FSUP-" + suffix).
		SetName("费用补录测试组织-" + suffix).
		SetKind("company").
		SetBaseCurrency("CNY").
		SetEnabled(true).
		Save(ctx)
	if err != nil {
		t.Fatalf("创建测试组织: %v", err)
	}
	customer, err := data.db.Partner.Create().
		SetOrganizationID(org.ID).
		SetCode("CUST-" + suffix).
		SetLegalName("费用补录测试客户-" + suffix).
		SetNormalizedName("费用补录测试客户-" + suffix).
		Save(ctx)
	if err != nil {
		t.Fatalf("创建测试客户: %v", err)
	}
	// CNY 属于全局基线数据（迁移种子已内置），存在即复用。
	if exists, currencyErr := data.db.Currency.Query().Where(currencyent.CodeEQ("CNY")).Exist(ctx); currencyErr != nil {
		t.Fatalf("查询币种: %v", currencyErr)
	} else if !exists {
		if _, createErr := data.db.Currency.Create().SetCode("CNY").SetName("人民币").Save(ctx); createErr != nil {
			t.Fatalf("创建币种: %v", createErr)
		}
	}
	billingUnit, billingErr := data.db.BillingUnit.Create().SetCode("FSUP-UNIT-" + suffix).SetName("补录测试票").SetEnabled(true).Save(ctx)
	if billingErr != nil {
		t.Fatalf("创建计费单位: %v", billingErr)
	}
	taxable, taxableErr := data.db.TaxableService.Create().SetOrganizationID(org.ID).SetName("补录测试应税服务-" + suffix).SetDefaultTaxRate("6").SetEnabled(true).Save(ctx)
	if taxableErr != nil {
		t.Fatalf("创建税务名称: %v", taxableErr)
	}
	feeSetting, settingErr := data.db.FeeSetting.Create().
		SetOrganizationID(org.ID).
		SetFeeCode("FSUP_TRUCK").
		SetNameZh("补录测试拖车费").
		SetDefaultCurrency("CNY").
		SetBillingUnitID(billingUnit.ID).
		SetTaxRate("6.00").
		SetTaxableServiceID(taxable.ID).
		SetEnabled(true).
		Save(ctx)
	if settingErr != nil {
		t.Fatalf("创建费用设置: %v", settingErr)
	}

	newUser := func(label string, dingTalk bool) *ent.User {
		create := data.db.User.Create().SetDisplayName("补录" + label + "-" + suffix).SetEnabled(true).SetIsBootstrapAdmin(false)
		if dingTalk {
			create = create.SetDingtalkUserid("dt-fsup-" + label + "-" + suffix)
		}
		u, userErr := create.Save(ctx)
		if userErr != nil {
			t.Fatalf("创建用户 %s: %v", label, userErr)
		}
		return u
	}
	newMembership := func(u *ent.User) *ent.Membership {
		m, memberErr := data.db.Membership.Create().SetUserID(u.ID).SetOrganizationID(org.ID).SetEnabled(true).Save(ctx)
		if memberErr != nil {
			t.Fatalf("创建成员关系: %v", memberErr)
		}
		return m
	}
	requester := newUser("发起人", true)
	newMembership(requester)
	employee := newUser("员工", true)
	// 审批人：目标组织 ORG 范围角色，真实持有 business.order.si.lock。
	approver := newUser("审批人", true)
	approverMembership := newMembership(approver)
	lockPerm, permErr := data.db.Permission.Create().
		SetKey("business.order.si.lock").
		SetName("海运进口订单锁定-补录测试-" + suffix).
		SetDescription("费用补录集成测试").
		SetGroup("order").
		Save(ctx)
	if permErr != nil {
		lockPerm, permErr = data.db.Permission.Query().Where(permissionent.KeyEQ("business.order.si.lock")).First(ctx)
		if permErr != nil {
			t.Fatalf("准备锁权限: %v", permErr)
		}
	}
	role, roleErr := data.db.Role.Create().
		SetOrganizationID(org.ID).
		SetCode("fsup_locker_" + suffix).
		SetName("补录锁资格-" + suffix).
		AddPermissions(lockPerm).
		Save(ctx)
	if roleErr != nil {
		t.Fatalf("创建锁资格角色: %v", roleErr)
	}
	if _, assignErr := data.db.RoleAssignment.Create().SetMembershipID(approverMembership.ID).SetRoleID(role.ID).Save(ctx); assignErr != nil {
		t.Fatalf("分配锁资格角色: %v", assignErr)
	}

	return &feeSupplementPostgresFixture{
		t: t, data: data, ctx: ctx,
		organizationID: org.ID, customerID: customer.ID,
		requesterID: requester.ID, approverID: approver.ID, employeeID: employee.ID,
		feeSettingID: feeSetting.ID, billingUnitID: billingUnit.ID,
		lockRoleID:     role.ID,
		usecase:        biz.NewOrderFeeSupplementUsecase(NewOrderFeeSupplementRepo(data)),
		commissionRepo: NewCommissionRepo(data),
		suffix:         suffix,
	}
}

// createOrder 创建 SI 测试订单并挂上费用大类服务类型。
func (f *feeSupplementPostgresFixture) createOrder(orderNo string, kinds ...orderent.BusinessType) *ent.Order {
	kind := orderent.BusinessTypeSI
	if len(kinds) > 0 {
		kind = kinds[0]
	}
	flow, direction := orderent.FlowStatusIMPORT_NOT_APPLICABLE, orderent.TradeDirectionImport
	if kind == orderent.BusinessTypeSE {
		flow, direction = orderent.FlowStatusDRAFT, orderent.TradeDirectionExport
	}
	f.t.Helper()
	order, err := f.data.db.Order.Create().
		SetIdempotencyKey(uuid.NewString()).
		SetOrganizationID(f.organizationID).
		SetOrderNo(orderNo).
		SetCustomerID(f.customerID).
		SetBusinessType(kind).
		SetFlowStatus(flow).
		// 进口经营日期按ETA；保留ETD用于独立运输事实。
		SetEtd("2026-09-16T00:00:00Z").
		SetEta("2026-09-16T00:00:00Z").
		SetTradeDirection(direction).
		SetTradeTerm(orderent.TradeTermFOB).
		SetPaymentTerm(orderent.PaymentTermPREPAID).
		SetTerminationStatus(orderent.TerminationStatusACTIVE).
		SetClosureStatus(orderent.ClosureStatusOPEN).
		SetVersion(1).
		Save(f.ctx)
	if err != nil {
		f.t.Fatalf("创建订单 %s: %v", orderNo, err)
	}
	seedSeaImportTestResources(f.t, f.data, f.ctx, order)
	return order
}

// lockOrder 直接锁定订单行（业务锁代次 1），不重复验证锁定事务本身。
func (f *feeSupplementPostgresFixture) lockOrder(order *ent.Order) {
	f.t.Helper()
	if _, err := f.data.db.Order.UpdateOne(order).
		SetLockedAt(time.Now().UTC()).
		SetLockedBy(f.approverID).
		SetLockGeneration(1).
		SetLockSource(orderent.LockSourceMANUAL).
		SetVersion(2).
		Save(f.ctx); err != nil {
		f.t.Fatalf("锁定订单: %v", err)
	}
}

func (f *feeSupplementPostgresFixture) requesterPrincipal() *biz.Principal {
	return &biz.Principal{UserID: f.requesterID, Organization: biz.Organization{ID: f.organizationID, Kind: biz.OrganizationKindCompany}, OrganizationNodes: []biz.OrganizationScopeNode{{ID: f.organizationID, Kind: biz.OrganizationKindCompany}}}
}

// setT 把断言目标切换到当前子测试，避免子测试通过父测试 t 触发 FailNow。
func (f *feeSupplementPostgresFixture) setT(t *testing.T) {
	f.t = t
}

func (f *feeSupplementPostgresFixture) approverPrincipal() *biz.Principal {
	return &biz.Principal{UserID: f.approverID, Organization: biz.Organization{ID: f.organizationID, Kind: biz.OrganizationKindCompany}, OrganizationNodes: []biz.OrganizationScopeNode{{ID: f.organizationID, Kind: biz.OrganizationKindCompany}}}
}

// CONFIRMED 提成行：历史总应收等于冻结已实现收入，总应付为指定快照。

// 数据库 CHECK 要求规则快照三元组完整：rule_id 与 rule_name 同时非空。

// createConfirmedDecrease 插入一条 CONFIRMED 冲减调整（改变证据集合 / 释放净额）。

// ---------------------------------------------------------------------------
// 场景 1：创建入口的锁判定、审批人解析与幂等
// ---------------------------------------------------------------------------

// CONFIRMED 提成，供成本敏感路由失败关闭测试使用；行上下文字段不可变，直接按
// 上下文插入。

// approveInitialFees 构造基础费用与明确的人工订单审核事实。
func (f *feeSupplementPostgresFixture) approveInitialFees(order *ent.Order) {
	for _, row := range []struct {
		direction orderfeeent.Direction
		amount    string
	}{{orderfeeent.DirectionRECEIVABLE, "1000"}, {orderfeeent.DirectionPAYABLE, "400"}} {
		_, err := f.data.db.OrderFee.Create().SetOrderID(order.ID).SetIdempotencyKey(uuid.NewString()).SetDirection(row.direction).SetFeeCode("BASE").SetFeeName("原费用").SetSettlementPartyID(f.customerID).SetBillingUnit("票").SetQuantity("1").SetUnitPrice(row.amount).SetTotalAmount(row.amount).SetTaxInclusive(true).SetNetAmount(row.amount).SetTaxAmount("0").SetCurrency("CNY").SetExchangeRate("1").SetExchangeRateSource(orderfeeent.ExchangeRateSourceSYSTEM).SetExchangeRateDate("2026-09-01").SetBaseCurrency("CNY").SetBaseCurrencyAmount(row.amount).Save(f.ctx)
		if err != nil {
			f.t.Fatal(err)
		}
	}
	seedManualOrderReviewForTest(f.t, f.data, order.ID, f.approverID)
}
