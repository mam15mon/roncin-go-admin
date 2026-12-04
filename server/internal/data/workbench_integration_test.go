package data

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	financebillent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financebill"
	financecashflowent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecashflow"

	rule "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecommissionrule"
	assignment "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecommissionruleassignment"
	verification "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeverification"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/membership"
	orderent "github.com/roncin/roncin-go-admin/server/internal/data/ent/order"
	attribution "github.com/roncin/roncin-go-admin/server/internal/data/ent/ordercommissionattribution"
	fee "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfee"
	correctionent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfeecorrectionrequest"
	lockent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderlockrecord"
	orderpersonnelent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderpersonnel"
	permissionent "github.com/roncin/roncin-go-admin/server/internal/data/ent/permission"
	"github.com/shopspring/decimal"
)

func TestWorkbenchSystemHasNoBaseCurrencyPostgres(t *testing.T) {
	data, cleanup := getIntegrationData(t)
	defer cleanup()
	systemID, companyID := newCrossCalcOrgTree(t, data)
	scope := biz.WorkbenchScope{OrganizationID: systemID, UserID: uuid.New(), Today: "2026-12-04"}
	repo := NewWorkbenchRepo(data)
	systemOverview, err := repo.GetOverview(t.Context(), scope)
	if err != nil || systemOverview.BaseCurrency != "" {
		t.Fatalf("系统工作台概览 = %+v, %v", systemOverview, err)
	}
	scope.OrganizationID = companyID
	companyOverview, err := repo.GetOverview(t.Context(), scope)
	if err != nil || companyOverview.BaseCurrency != "CAD" {
		t.Fatalf("公司工作台概览 = %+v, %v", companyOverview, err)
	}
}

// 工作台集成夹具：单一 SE 订单（应收 1000 / 应付 400 费用）+ 一张
// 应收账单（1000）+ 一张部分核销（400）的 ACTIVE 核销单，供门禁、预计机会、
// 应收未结与财务摘要矩阵复用。
type workbenchIntegrationFixture struct {
	t                *testing.T
	data             *Data
	organizationID   uuid.UUID
	customerID       uuid.UUID
	actorID          uuid.UUID
	orderID          uuid.UUID
	orderNo          string
	receivableFeeID  uuid.UUID
	receivableBillID uuid.UUID
	verificationID   uuid.UUID
	suffix           string
}

const workbenchIntegrationDate = "2026-08-30"

func newWorkbenchIntegrationFixture(t *testing.T) *workbenchIntegrationFixture {
	t.Helper()
	data, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)

	ctx := context.Background()
	suffix := strings.ReplaceAll(uuid.NewString(), "-", "")[:12]

	org, err := data.db.Organization.Create().
		SetCode("WB-" + suffix).
		SetName("工作台测试组织-" + suffix).
		SetKind("company").
		SetBaseCurrency("CNY").
		SetEnabled(true).
		Save(ctx)
	if err != nil {
		t.Fatalf("创建测试组织: %v", err)
	}
	actor, err := data.db.User.Create().
		SetUsername("wb_actor_" + suffix).
		SetDisplayName("工作台操作员-" + suffix).
		SetEnabled(true).
		SetIsBootstrapAdmin(false).
		Save(ctx)
	if err != nil {
		t.Fatalf("创建测试操作员: %v", err)
	}
	if _, err = data.db.Membership.Create().SetOrganizationID(org.ID).SetUserID(actor.ID).SetEnabled(true).Save(ctx); err != nil {
		t.Fatalf("创建测试操作员成员资格: %v", err)
	}
	customer, err := data.db.Partner.Create().
		SetOrganizationID(org.ID).
		SetCode("CUST-WB-" + suffix).
		SetLegalName("工作台测试客户-" + suffix).
		SetNormalizedName("工作台测试客户-" + suffix).
		Save(ctx)
	if err != nil {
		t.Fatalf("创建测试客户: %v", err)
	}
	fixture := &workbenchIntegrationFixture{t: t, data: data, organizationID: org.ID, customerID: customer.ID, actorID: actor.ID, suffix: suffix}

	orderNo := "WB-SE" + suffix
	order, err := data.db.Order.Create().
		SetIdempotencyKey(uuid.NewString()).
		SetOrganizationID(org.ID).
		SetOrderNo(orderNo).
		SetCustomerID(customer.ID).
		SetBusinessType(orderent.BusinessTypeSE).
		SetTradeDirection(orderent.TradeDirectionExport).
		SetTradeTerm(orderent.TradeTermFOB).
		SetPaymentTerm(orderent.PaymentTermPREPAID).
		SetOrderDate(workbenchIntegrationDate).
		Save(ctx)
	if err != nil {
		t.Fatalf("创建测试订单: %v", err)
	}
	fixture.orderID = order.ID
	fixture.orderNo = orderNo

	receivableFee, err := data.db.OrderFee.Create().
		SetOrderID(order.ID).
		SetIdempotencyKey("wb-fee-rec-" + suffix).
		SetDirection(fee.DirectionRECEIVABLE).
		SetFeeCode("OCEAN_FREIGHT").
		SetFeeName("海运费").
		SetSettlementPartyID(customer.ID).
		SetBillingUnit("票").
		SetQuantity("1.0000").
		SetUnitPrice("1000.0000").
		SetTotalAmount("1000.00000000").
		SetNetAmount("1000.00000000").
		SetTaxAmount("0.00000000").
		SetCurrency("CNY").
		SetExchangeRate("1.00000000").
		SetExchangeRateSource(fee.ExchangeRateSourceSYSTEM).
		SetExchangeRateDate(workbenchIntegrationDate).
		SetBaseCurrency("CNY").
		SetBaseCurrencyAmount("1000.00000000").
		SetVersion(1).
		Save(ctx)
	if err != nil {
		t.Fatalf("创建测试应收费用: %v", err)
	}
	fixture.receivableFeeID = receivableFee.ID
	if _, err = data.db.OrderFee.Create().
		SetOrderID(order.ID).
		SetIdempotencyKey("wb-fee-pay-" + suffix).
		SetDirection(fee.DirectionPAYABLE).
		SetFeeCode("COST").
		SetFeeName("成本费").
		SetSettlementPartyID(customer.ID).
		SetBillingUnit("票").
		SetQuantity("1.0000").
		SetUnitPrice("400.0000").
		SetTotalAmount("400.00000000").
		SetNetAmount("400.00000000").
		SetTaxAmount("0.00000000").
		SetCurrency("CNY").
		SetExchangeRate("1.00000000").
		SetExchangeRateSource(fee.ExchangeRateSourceSYSTEM).
		SetExchangeRateDate(workbenchIntegrationDate).
		SetBaseCurrency("CNY").
		SetBaseCurrencyAmount("400.00000000").
		SetVersion(1).
		Save(ctx); err != nil {
		t.Fatalf("创建测试应付费用: %v", err)
	}

	billCreate := data.db.FinanceBill.Create().SetCreatedBy(actor.ID).
		SetOrganizationID(org.ID).
		SetBillNo("WB-BILL-" + suffix).
		SetIdempotencyKey("wb-bill-" + suffix).
		SetDirection(financebillent.DirectionRECEIVABLE).
		SetSettlementPartyID(customer.ID).
		SetSettlementPartyName(customer.LegalName).
		SetCurrency("CNY").
		SetBaseCurrency("CNY").
		SetExchangeRate("1.00000000").
		SetExchangeRateSource(financebillent.ExchangeRateSourceSYSTEM).
		SetExchangeRateDate(workbenchIntegrationDate).
		SetTotalAmount("1000.00000000").
		SetNetAmount("1000.00000000").
		SetTaxAmount("0.00000000").
		SetBaseCurrencyAmount("1000.00000000").
		SetFeeCount(1).
		SetBillDate(workbenchIntegrationDate).
		SetVersion(1)
	bill, saveErr := withTestFinanceBillSettlementAccountSnapshot(billCreate, uuid.New(), "CNY").Save(ctx)
	if saveErr != nil {
		t.Fatalf("创建测试应收账单: %v", saveErr)
	}
	fixture.receivableBillID = bill.ID
	if _, err = data.db.FinanceBillLine.Create().
		SetBillID(bill.ID).
		SetOrderID(order.ID).
		SetOrderFeeID(receivableFee.ID).
		SetOrderNo(order.OrderNo).
		SetFeeCode(receivableFee.FeeCode).
		SetFeeName(receivableFee.FeeName).
		SetQuantity("1.0000").
		SetUnitPrice("1000.0000").
		SetTotalAmount("1000.00000000").
		SetNetAmount("1000.00000000").
		SetTaxAmount("0.00000000").
		SetCurrency("CNY").
		SetExchangeRate("1.00000000").
		SetBaseCurrencyAmount("1000.00000000").
		SetBaseCurrency("CNY").
		SetActive(true).
		Save(ctx); err != nil {
		t.Fatalf("创建测试账单明细: %v", err)
	}

	cashflow, err := data.db.FinanceCashflow.Create().
		SetOrganizationID(org.ID).
		SetFlowNo("WB-FLOW-" + suffix).
		SetIdempotencyKey("wb-cashflow-" + suffix).
		SetDirection(financecashflowent.DirectionRECEIVABLE).
		SetSettlementPartyID(customer.ID).
		SetSettlementPartyName(customer.LegalName).
		SetCurrency("CNY").
		SetAmount("400.00000000").
		SetExchangeRate("1.00000000").
		SetExchangeRateSource(financecashflowent.ExchangeRateSourceSYSTEM).
		SetExchangeRateDate(workbenchIntegrationDate).
		SetBaseCurrency("CNY").
		SetBaseAmount("400.00000000").
		SetTransactionDate(workbenchIntegrationDate).
		SetOurAccount("测试账户").
		SetPaymentMethod("BANK_TRANSFER").
		SetVersion(1).
		Save(ctx)
	if err != nil {
		t.Fatalf("创建测试资金流水: %v", err)
	}
	verificationItem, err := data.db.FinanceVerification.Create().SetCreatedAt(time.Date(2026, 8, 30, 0, 0, 0, 0, time.UTC)).
		SetOrganizationID(org.ID).
		SetVerificationNo("WB-VR-" + suffix).
		SetIdempotencyKey("wb-verification-" + suffix).
		SetDirection(verification.DirectionRECEIVABLE).
		SetSettlementPartyID(customer.ID).
		SetSettlementPartyName(customer.LegalName).
		SetCurrency("CNY").
		SetAmount("400.00000000").
		SetBaseCurrency("CNY").
		SetBaseAmount("400.00000000").
		SetBillBaseAmount("400.00000000").
		SetCashflowBaseAmount("400.00000000").
		SetExchangeGainLoss("0.00000000").
		SetVerificationDate(workbenchIntegrationDate).
		SetVersion(1).
		Save(ctx)
	if err != nil {
		t.Fatalf("创建测试核销单: %v", err)
	}
	fixture.verificationID = verificationItem.ID
	if _, err = data.db.FinanceVerificationAllocation.Create().
		SetVerificationID(verificationItem.ID).
		SetCashflowID(cashflow.ID).
		SetBillID(bill.ID).
		SetCashflowNo(cashflow.FlowNo).
		SetBillNo(bill.BillNo).
		SetAmount("400.00000000").
		SetBillBaseAmount("400.00000000").
		SetCashflowBaseAmount("400.00000000").
		SetExchangeGainLoss("0.00000000").
		Save(ctx); err != nil {
		t.Fatalf("创建测试核销分摊: %v", err)
	}
	return fixture
}

// newEmployee 创建启用员工与组织成员关系。
func (f *workbenchIntegrationFixture) newEmployee(label string) uuid.UUID {
	f.t.Helper()
	ctx := context.Background()
	employee, err := f.data.db.User.Create().
		SetUsername("wb_" + label + "_" + f.suffix).
		SetDisplayName("工作台员工-" + label + "-" + f.suffix).
		SetEnabled(true).
		SetIsBootstrapAdmin(false).
		Save(ctx)
	if err != nil {
		f.t.Fatalf("创建测试员工 %s: %v", label, err)
	}
	if _, err = f.data.db.Membership.Create().SetOrganizationID(f.organizationID).SetUserID(employee.ID).SetEnabled(true).Save(ctx); err != nil {
		f.t.Fatalf("创建测试员工 %s 成员资格: %v", label, err)
	}
	return employee.ID
}

// addPersonnel 把员工挂到订单协作人员。
func (f *workbenchIntegrationFixture) addPersonnel(employeeID uuid.UUID, role orderpersonnelent.Role) {
	f.t.Helper()
	if _, err := f.data.db.OrderPersonnel.Create().
		SetOrderID(f.orderID).
		SetUserID(employeeID).
		SetOrganizationID(f.organizationID).
		SetRole(role).
		Save(context.Background()); err != nil {
		f.t.Fatalf("创建测试订单协作人员: %v", err)
	}
}

// addAttribution 为员工追加订单提成归属（销售）。
func (f *workbenchIntegrationFixture) addAttribution(employeeID uuid.UUID, role biz.CommissionPersonnelRole) {
	f.t.Helper()
	if _, err := f.data.db.OrderCommissionAttribution.Create().
		SetOrganizationID(f.organizationID).
		SetOrderID(f.orderID).
		SetCustomerID(f.customerID).
		SetSourceAssignmentID(uuid.New()).
		SetEmployeeID(employeeID).
		SetEmployeeName("工作台员工-" + employeeID.String()[:8]).
		SetPersonnelRole(attribution.PersonnelRole(role)).
		SetAttributedAt(time.Now()).
		Save(context.Background()); err != nil {
		f.t.Fatalf("创建测试提成归属: %v", err)
	}
}

// workbenchRuleInfo 是测试方案的主键与全名。
type workbenchRuleInfo struct {
	ID   uuid.UUID
	Name string
}

// newRule 创建提成方案并返回主键与全名。
func (f *workbenchIntegrationFixture) newRule(name string, role biz.CommissionPersonnelRole, ratePercent, effectiveFrom string, effectiveTo *string) workbenchRuleInfo {
	f.t.Helper()
	fullName := name + "-" + f.suffix
	create := f.data.db.FinanceCommissionRule.Create().
		SetOrganizationID(f.organizationID).
		SetName(fullName).
		SetPersonnelRole(rule.PersonnelRole(role)).
		SetCalculationBasis(rule.CalculationBasisREALIZED_PROFIT).
		SetRatePercent(ratePercent).
		SetEffectiveFrom(effectiveFrom).
		SetEnabled(true).
		SetVersion(1)
	if effectiveTo != nil {
		create = create.SetEffectiveTo(*effectiveTo)
	}
	item, err := create.Save(context.Background())
	if err != nil {
		f.t.Fatalf("创建测试提成方案: %v", err)
	}
	return workbenchRuleInfo{ID: item.ID, Name: fullName}
}

// assign 为员工追加未取消分配段。
func (f *workbenchIntegrationFixture) assign(ruleID, employeeID uuid.UUID, effectiveFrom string, effectiveTo *string) {
	f.t.Helper()
	create := f.data.db.FinanceCommissionRuleAssignment.Create().
		SetOrganizationID(f.organizationID).
		SetRuleID(ruleID).
		SetEmployeeID(employeeID).
		SetEffectiveFrom(effectiveFrom).
		SetCreatedBy(f.actorID)
	if effectiveTo != nil {
		create = create.SetEffectiveTo(*effectiveTo)
	}
	if _, err := create.Save(context.Background()); err != nil {
		f.t.Fatalf("创建测试方案员工分配: %v", err)
	}
}

// cancelAssignment 以撤销标记模拟「仅取消记录」。
func (f *workbenchIntegrationFixture) cancelAssignment(assignmentID uuid.UUID) {
	f.t.Helper()
	now := time.Now().UTC()
	if _, err := f.data.db.FinanceCommissionRuleAssignment.Update().
		Where(assignment.IDEQ(assignmentID)).
		SetCancelledAt(now).
		SetCancelledBy(f.actorID).
		Save(context.Background()); err != nil {
		f.t.Fatalf("撤销测试分配: %v", err)
	}
}

// createCommission 直接落库一条提成快照，用于历史事实与财务摘要矩阵。

// createAdjustment 直接落库一条调整单。

// createPendingCorrectionRequest 建立人工审核依据及待审费用更正。
func (f *workbenchIntegrationFixture) createPendingCorrectionRequest(requestedBy uuid.UUID) (uuid.UUID, uuid.UUID) {
	f.t.Helper()
	order, err := f.data.db.Order.Create().
		SetIdempotencyKey(uuid.NewString()).
		SetOrganizationID(f.organizationID).
		SetOrderNo("WB-AE" + f.suffix).
		SetCustomerID(f.customerID).
		SetBusinessType(orderent.BusinessTypeAE).
		SetTradeDirection(orderent.TradeDirectionExport).
		SetPaymentTerm(orderent.PaymentTermPREPAID).
		SetOrderDate(workbenchIntegrationDate).
		Save(context.Background())
	if err != nil {
		f.t.Fatal(err)
	}
	seedManualOrderReviewForTest(f.t, f.data, order.ID, f.actorID)
	lockRecord, err := f.data.db.OrderLockRecord.Query().Where(lockent.OrderIDEQ(order.ID), lockent.UnlockedAtIsNil()).Only(context.Background())
	if err != nil {
		f.t.Fatal(err)
	}
	after, err := json.Marshal(&biz.OrderFee{FeeCode: "DOC_FEE", FeeName: "单证费", Currency: "CNY", TotalAmount: decimal.RequireFromString("100")})
	if err != nil {
		f.t.Fatal(err)
	}
	item, err := f.data.db.OrderFeeCorrectionRequest.Create().
		SetOrganizationID(f.organizationID).
		SetOrderID(order.ID).
		SetOperation(correctionent.OperationADD).
		SetLockRecordID(lockRecord.ID).
		SetLockGeneration(order.LockGeneration + 1).
		SetApprovedFeeContentVersion(order.FeeContentVersion).
		SetApprovedFeeReviewVersion(order.FeeReviewVersion).
		SetAfterSnapshot(after).
		SetIdempotencyKey("wb-correction-" + uuid.NewString()).
		SetRequestFingerprint("wb-fp-" + strings.ReplaceAll(uuid.NewString(), "-", "")[:24]).
		SetReason("工作台测试费用更正").
		SetRequestedBy(requestedBy).
		SetRequestedAt(time.Now().UTC()).
		SetStatus(correctionent.StatusPENDING).
		SetVersion(1).
		Save(context.Background())
	if err != nil {
		f.t.Fatalf("创建测试费用更正申请: %v", err)
	}
	return item.ID, order.ID
}

// grantOrderReviewPermission 授予员工空运出口订单审核资格。
func (f *workbenchIntegrationFixture) grantOrderReviewPermission(employeeID uuid.UUID) {
	f.grantWorkbenchPermission(employeeID, "business.order.ae.read", "business.order.ae.update", "business.order.ae.fee.read", "business.order.ae.lock")
}

func (f *workbenchIntegrationFixture) grantWorkbenchPermission(employeeID uuid.UUID, permKeys ...string) {
	f.t.Helper()
	ctx := context.Background()
	membershipItem, err := f.data.db.Membership.Query().
		Where(membership.OrganizationIDEQ(f.organizationID), membership.UserIDEQ(employeeID)).
		Only(ctx)
	if err != nil {
		f.t.Fatalf("查询成员资格: %v", err)
	}
	permissions := make([]*ent.Permission, 0, len(permKeys))
	for _, permKey := range permKeys {
		permissionItem, createErr := f.data.db.Permission.Create().
			SetKey(permKey).
			SetName("订单审核-工作台测试-" + f.suffix).
			SetDescription("工作台集成测试").
			SetGroup("order").
			Save(ctx)
		if createErr != nil {
			permissionItem, createErr = f.data.db.Permission.Query().Where(permissionent.KeyEQ(permKey)).First(ctx)
			if createErr != nil {
				f.t.Fatalf("准备审核权限: %v", createErr)
			}
		}
		permissions = append(permissions, permissionItem)
	}
	roleItem, err := f.data.db.Role.Create().
		SetOrganizationID(f.organizationID).
		SetCode("wb_reviewer_" + strings.ReplaceAll(uuid.NewString(), "-", "")[:10]).
		SetName("工作台费用审核资格-" + f.suffix).
		AddPermissions(permissions...).
		Save(ctx)
	if err != nil {
		f.t.Fatalf("创建审核资格角色: %v", err)
	}
	if _, err := f.data.db.RoleAssignment.Create().SetMembershipID(membershipItem.ID).SetRoleID(roleItem.ID).Save(ctx); err != nil {
		f.t.Fatalf("分配审核资格角色: %v", err)
	}
}

func (f *workbenchIntegrationFixture) repo() biz.WorkbenchRepo { return NewWorkbenchRepo(f.data) }

func (f *workbenchIntegrationFixture) scope(userID uuid.UUID, mutate func(*biz.WorkbenchScope)) biz.WorkbenchScope {
	now := time.Now()
	scope := biz.WorkbenchScope{
		OrganizationID:                f.organizationID,
		ReadableOrderBusinessTypes:    []biz.OrderBusinessType{biz.OrderBusinessSE, biz.OrderBusinessAE},
		ReadableFeeBusinessTypes:      []biz.OrderBusinessType{biz.OrderBusinessSE, biz.OrderBusinessAE},
		ReadableAbnormalBusinessTypes: []biz.OrderBusinessType{biz.OrderBusinessSE, biz.OrderBusinessAE},
		UserID:                        userID,
		Today:                         biz.FinanceBusinessDate(now),
		Now:                           now,
	}
	if mutate != nil {
		mutate(&scope)
	}
	return scope
}

func TestWorkbenchOrderOverviewPostgres(t *testing.T) {
	f := newWorkbenchIntegrationFixture(t)
	ctx := t.Context()
	db := f.data.db
	employee := f.newEmployee("schedule")
	f.addPersonnel(employee, orderpersonnelent.RoleOPERATOR)
	assign := func(order *ent.Order, userID uuid.UUID, role orderpersonnelent.Role) {
		t.Helper()
		db.OrderPersonnel.Create().SetOrderID(order.ID).SetOrganizationID(order.OrganizationID).SetUserID(userID).SetRole(role).ExecX(ctx)
	}
	newOrder := func(no string, business orderent.BusinessType, etd, eta string) *ent.OrderCreate {
		q := db.Order.Create().SetOrganizationID(f.organizationID).SetCustomerID(f.customerID).
			SetOrderNo(no).SetIdempotencyKey(uuid.NewString()).SetBusinessType(business).
			SetTradeDirection(orderent.TradeDirectionExport).SetPaymentTerm(orderent.PaymentTermPREPAID).
			SetEtd(etd).SetEta(eta)
		if business == orderent.BusinessTypeSI || business == orderent.BusinessTypeAI {
			q.SetTradeDirection(orderent.TradeDirectionImport).SetFlowStatus(orderent.FlowStatusIMPORT_NOT_STARTED)
		}
		return q
	}
	const todayUTC = "2026-05-31T16:00:00Z"
	const lastDayUTC = "2026-06-08T15:59:59Z"
	assign(newOrder("B-TODAY", orderent.BusinessTypeSE, todayUTC, "").SaveX(ctx), employee, orderpersonnelent.RoleOPERATOR)
	todayOrder := newOrder("A-TODAY", orderent.BusinessTypeSE, todayUTC, "").
		SetLockedAt(time.Now()).SetLockedBy(f.actorID).SetLockGeneration(1).SaveX(ctx)
	assign(todayOrder, employee, orderpersonnelent.RoleOPERATOR)
	assign(todayOrder, employee, orderpersonnelent.RoleSALES)
	imported := newOrder("D-IMPORT", orderent.BusinessTypeSI, "2026-06-10T00:00:00Z", lastDayUTC).SaveX(ctx)
	assign(imported, employee, orderpersonnelent.RoleOPERATOR)
	for i := range 6 {
		item := newOrder(fmt.Sprintf("Z-%d", i), orderent.BusinessTypeSE, lastDayUTC, "").SaveX(ctx)
		assign(item, employee, orderpersonnelent.RoleOPERATOR)
	}
	airExport := newOrder("C-AIR", orderent.BusinessTypeAE, "2026-06-12T00:00:00Z", "").SaveX(ctx)
	assign(airExport, employee, orderpersonnelent.RoleOPERATOR)
	airline := db.Airline.Create().SetIataCode("WZ").SetNameZh("工作台航空").SetNameEn("Workbench Airline").SetCountryCode("CN").SaveX(ctx)
	airport := db.Airport.Create().SetIataCode("WZZ").SetIcaoCode("WZZZ").SetNameEn("Workbench Airport").SetCountryCode("CN").SaveX(ctx)
	newMaster := func(no, etd string) *ent.AirMasterWaybill {
		return db.AirMasterWaybill.Create().SetBusinessType("AE").SetOrganizationID(f.organizationID).SetMasterNo(no).
			SetAirlineID(airline.ID).SetOriginAirportID(airport.ID).SetDestinationAirportID(airport.ID).SetEtd(etd).SaveX(ctx)
	}
	oldMaster := newMaster("99912345678", todayUTC)
	currentMaster := newMaster("99912345679", "2026-06-01T16:00:00Z")
	linkedAt := time.Date(2026, 5, 20, 0, 0, 0, 0, time.UTC)
	db.AirMasterWaybillOrderLink.Create().SetOrganizationID(f.organizationID).SetOrderID(airExport.ID).SetMasterWaybillID(oldMaster.ID).
		SetDocumentMode("DIRECT").SetStartedAt(linkedAt.AddDate(0, 0, -1)).SetStatus("ENDED").SetEndedAt(linkedAt).SetEndedReason("改配").ExecX(ctx)
	db.AirMasterWaybillOrderLink.Create().SetOrganizationID(f.organizationID).SetOrderID(airExport.ID).SetMasterWaybillID(currentMaster.ID).
		SetDocumentMode("DIRECT").SetStartedAt(linkedAt).ExecX(ctx)

	assign(newOrder("YESTERDAY", orderent.BusinessTypeSE, "2026-05-31T15:59:59Z", "").SaveX(ctx), employee, orderpersonnelent.RoleOPERATOR)
	assign(newOrder("DAY-8", orderent.BusinessTypeSE, "2026-06-08T16:00:00Z", "").SaveX(ctx), employee, orderpersonnelent.RoleOPERATOR)
	assign(newOrder("CLOSED", orderent.BusinessTypeSE, todayUTC, "").SetClosureStatus(orderent.ClosureStatusCLOSED).
		SetClosureReason("已结案").SetClosedAt(linkedAt).SetClosedBy(f.actorID).SaveX(ctx), employee, orderpersonnelent.RoleOPERATOR)
	assign(newOrder("TERMINATED", orderent.BusinessTypeSE, todayUTC, "").SetTerminationStatus(orderent.TerminationStatusTERMINATED).
		SetTerminationType(orderent.TerminationTypeCUSTOMS_RETURN).SetTerminationReason("已退关").
		SetTerminatedAt(linkedAt).SetTerminatedBy(f.actorID).SaveX(ctx), employee, orderpersonnelent.RoleOPERATOR)
	assign(newOrder("NO-PERMISSION", orderent.BusinessTypeAI, "", todayUTC).SaveX(ctx), employee, orderpersonnelent.RoleOPERATOR)
	assign(newOrder("OTHER-EMPLOYEE", orderent.BusinessTypeSE, todayUTC, "").SaveX(ctx), f.actorID, orderpersonnelent.RoleOPERATOR)
	otherOrg := db.Organization.Create().SetCode("WB-OTHER-" + f.suffix).SetName("另一公司").
		SetKind("company").SetBaseCurrency("CNY").SaveX(ctx)
	otherCustomer := db.Partner.Create().SetOrganizationID(otherOrg.ID).SetCode("OTHER").SetLegalName("另一公司客户").SetNormalizedName("另一公司客户").SaveX(ctx)
	db.Membership.Create().SetOrganizationID(otherOrg.ID).SetUserID(employee).SetEnabled(true).ExecX(ctx)
	assign(newOrder("OTHER-ORG", orderent.BusinessTypeSE, todayUTC, "").SetOrganizationID(otherOrg.ID).
		SetCustomerID(otherCustomer.ID).SaveX(ctx), employee, orderpersonnelent.RoleOPERATOR)

	scope := f.scope(employee, func(s *biz.WorkbenchScope) {
		s.Today = "2026-06-01"
		s.ReadableOrderBusinessTypes = []biz.OrderBusinessType{biz.OrderBusinessSE, biz.OrderBusinessSI, biz.OrderBusinessAE}
	})
	read := func(scope biz.WorkbenchScope) biz.WorkbenchOrderOverview {
		t.Helper()
		overview, err := f.repo().GetOverview(ctx, scope)
		if err != nil {
			t.Fatalf("读取工作台订单态势: %v", err)
		}
		return overview.OrderOverview
	}
	got := read(scope)
	if got.ActiveOrderCount != 13 || got.UnlockedOrderCount != 12 || got.UpcomingScheduleCount != 10 {
		t.Fatalf("活跃、未锁或临期全量计数不符: %+v", got)
	}
	var orderNos []string
	for _, reminder := range got.UpcomingSchedules {
		orderNos = append(orderNos, reminder.OrderNo)
	}
	if !slices.Equal(orderNos, []string{"A-TODAY", "B-TODAY", "C-AIR", "D-IMPORT", "Z-0", "Z-1", "Z-2", "Z-3"}) {
		t.Fatalf("提醒顺序或上限不符: %v", orderNos)
	}
	for _, expected := range []struct {
		index      int
		order      *ent.Order
		kind, date string
		days       int32
	}{
		{0, todayOrder, "ETD", "2026-06-01", 0},
		{2, airExport, "ETD", "2026-06-02", 1},
		{3, imported, "ETA", "2026-06-08", 7},
	} {
		item := got.UpcomingSchedules[expected.index]
		if item.OrderID != expected.order.ID || item.BusinessType != string(expected.order.BusinessType) ||
			item.FlowStatus != string(expected.order.FlowStatus) || item.CustomerName != "工作台测试客户-"+f.suffix ||
			item.ScheduleKind != expected.kind || item.ScheduleDate != expected.date || item.DaysUntil != expected.days {
			t.Fatalf("临期航期投影不符: %+v", item)
		}
	}
	withoutSchedules := scope
	withoutSchedules.Today = "2026-07-01"
	if got := read(withoutSchedules); got.ActiveOrderCount != 13 || got.UnlockedOrderCount != 12 || got.UpcomingScheduleCount != 0 || len(got.UpcomingSchedules) != 0 {
		t.Fatalf("无临期航期时应保留活跃订单计数: %+v", got)
	}
	scope.ReadableOrderBusinessTypes = nil
	if got := read(scope); got.ActiveOrderCount != 0 || got.UnlockedOrderCount != 0 || got.UpcomingScheduleCount != 0 || got.UpcomingSchedules == nil || len(got.UpcomingSchedules) != 0 {
		t.Fatalf("无可读协作范围应返回零值与空切片: %+v", got)
	}
}

// TestWorkbenchOverviewGateMatrixPostgres 覆盖门禁矩阵：无分配无历史、未来方案
// 分配、过期分配但有历史、仅取消记录、订单协作但固定薪。

// f0AssignmentID 创建分配并返回分配 ID。
func f0AssignmentID(fixture *workbenchIntegrationFixture, ruleID, employeeID uuid.UUID) uuid.UUID {
	fixture.t.Helper()
	item, err := fixture.data.db.FinanceCommissionRuleAssignment.Create().
		SetOrganizationID(fixture.organizationID).
		SetRuleID(ruleID).
		SetEmployeeID(employeeID).
		SetEffectiveFrom("2026-01-01").
		SetCreatedBy(fixture.actorID).
		Save(context.Background())
	if err != nil {
		fixture.t.Fatalf("创建测试分配: %v", err)
	}
	return item.ID
}

// TestWorkbenchEstimatedOpportunityPostgres 覆盖预计可计提：唯一命中方案与分配
// 的来源形成机会；生成有效提成后不再是机会；固定薪员工无机会。

// TestWorkbenchReceivablesPostgres 覆盖本人应收未结项：部分核销账单按原币展示
// 未结余额与逾期口径，已结清来源不计入。
func TestWorkbenchReceivablesPostgres(t *testing.T) {
	if os.Getenv("RONCIN_INTEGRATION_DATABASE_SOURCE") == "" {
		t.Skip("未配置临时 PostgreSQL 集成测试数据库")
	}

	fixture := newWorkbenchIntegrationFixture(t)
	employee := fixture.newEmployee("sales")
	fixture.addAttribution(employee, biz.CommissionRoleSales)

	// 夹具账单 1000 已被核销 400，未结 600。
	result, err := fixture.repo().ListMyReceivables(context.Background(), fixture.scope(employee, nil), biz.WorkbenchReceivableFilter{Page: 1, PageSize: 20})
	if err != nil {
		t.Fatalf("读取本人应收未结: %v", err)
	}
	if result.Total != 1 || len(result.Items) != 1 {
		t.Fatalf("应仅返回一张部分核销账单: total=%d", result.Total)
	}
	item := result.Items[0]
	if item.BillID != fixture.receivableBillID {
		t.Fatalf("返回账单不正确: %+v", item)
	}
	if !item.UnverifiedAmount.Equal(decimal.RequireFromString("600")) {
		t.Fatalf("未结余额 = %s，期望 600", item.UnverifiedAmount)
	}
	if item.Currency != "CNY" || item.OverdueDays < 0 {
		t.Fatalf("币种与逾期口径不正确: %+v", item)
	}

	// 无归属员工看不到该账单。
	other := fixture.newEmployee("other")
	emptyResult, err := fixture.repo().ListMyReceivables(context.Background(), fixture.scope(other, nil), biz.WorkbenchReceivableFilter{Page: 1, PageSize: 20})
	if err != nil {
		t.Fatalf("读取他人应收未结: %v", err)
	}
	if emptyResult.Total != 0 {
		t.Fatalf("无提成归属员工不应看到他人账单: %d", emptyResult.Total)
	}
}

// TestWorkbenchFinanceSummaryPostgres 覆盖财务/审批摘要：权限标记由范围控制、
// 待执行系统冲减计数、费用更正补审仅统计实时有资格者。
func TestWorkbenchFinanceSummaryPostgres(t *testing.T) {
	if os.Getenv("RONCIN_INTEGRATION_DATABASE_SOURCE") == "" {
		t.Skip("未配置临时 PostgreSQL 集成测试数据库")
	}

	fixture := newWorkbenchIntegrationFixture(t)
	ctx := context.Background()
	commissionEmployee := fixture.newEmployee("emp")
	requestID, requestOrderID := fixture.createPendingCorrectionRequest(commissionEmployee)

	t.Run("无财务权限时计数缺省", func(t *testing.T) {
		overview, err := fixture.repo().GetOverview(ctx, fixture.scope(commissionEmployee, nil))
		if err != nil {
			t.Fatalf("读取概览: %v", err)
		}
		if overview.Finance.CanReadCommission || overview.Finance.PendingCommissionApplicationCount != 0 {
			t.Fatalf("无读取权限时提成计数不应返回: %+v", overview.Finance)
		}
		if overview.Finance.PendingCorrectionApprovalCount != 0 {
			t.Fatalf("无实时资格时补录审批计数应为零")
		}
	})

	t.Run("财务读取权限与待执行系统冲减计数", func(t *testing.T) {
		overview, err := fixture.repo().GetOverview(ctx, fixture.scope(commissionEmployee, func(s *biz.WorkbenchScope) {
			s.CommissionReadable = true
			s.CommissionManageable = true
		}))
		if err != nil {
			t.Fatalf("读取概览: %v", err)
		}
		if !overview.Finance.CanReadCommission || !overview.Finance.CanManageCommission {
			t.Fatalf("权限标记应随范围置真: %+v", overview.Finance)
		}
		if overview.Finance.PendingCommissionApplicationCount != 0 {
			t.Fatalf("新夹具无待审申请: %d", overview.Finance.PendingCommissionApplicationCount)
		}

	})

	t.Run("费用更正补审只统计实时有资格者", func(t *testing.T) {
		approver := fixture.newEmployee("approver")
		fixture.grantOrderReviewPermission(approver)
		overview, err := fixture.repo().GetOverview(ctx, fixture.scope(approver, nil))
		if err != nil {
			t.Fatalf("读取审批人概览: %v", err)
		}
		if overview.Finance.PendingCorrectionApprovalCount != 1 || len(overview.Finance.PendingCorrectionApprovals) != 1 {
			t.Fatalf("实时有资格审批人应看到 1 条待办: %+v", overview.Finance)
		}
		item := overview.Finance.PendingCorrectionApprovals[0]
		if item.OrderID != requestOrderID || item.RequestID != requestID || item.FeeCode != "DOC_FEE" {
			t.Fatalf("审批待办投影不正确: %+v", item)
		}
		if item.Amount.Sign() <= 0 {
			t.Fatalf("审批待办金额应大于零")
		}
	})

	t.Run("其他业务线订单锁角色不能获得补审候选", func(t *testing.T) {
		locker := fixture.newEmployee("locker")
		fixture.grantWorkbenchPermission(locker, "business.order.se.lock")
		overview, err := fixture.repo().GetOverview(ctx, fixture.scope(locker, nil))
		if err != nil {
			t.Fatal(err)
		}
		if overview.Finance.PendingCorrectionApprovalCount != 0 || len(overview.Finance.PendingCorrectionApprovals) != 0 {
			t.Fatalf("其他业务线锁角色不具备补审资格: %+v", overview.Finance)
		}
	})
	t.Run("bootstrap 身份不自动获得审批资格", func(t *testing.T) {
		overview, err := fixture.repo().GetOverview(ctx, fixture.scope(commissionEmployee, func(s *biz.WorkbenchScope) {
			s.IsBootstrapAdmin = true
		}))
		if err != nil {
			t.Fatalf("读取概览: %v", err)
		}
		if overview.Finance.PendingCorrectionApprovalCount != 0 {
			t.Fatalf("bootstrap 身份不能代替审核 grant: %d", overview.Finance.PendingCorrectionApprovalCount)
		}
	})
}

// TestWorkbenchListMyCommissionsPostgres 覆盖本人提成明细分页、状态与日期过滤
// 以及调整明细嵌套。
