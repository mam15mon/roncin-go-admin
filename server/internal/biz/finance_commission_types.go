package biz

import (
	"context"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
	"time"
)

type CommissionPersonnelRole string
type CommissionCalculationBasis string
type CommissionAdjustmentDirection string

const (
	CommissionRoleSales            CommissionPersonnelRole       = "SALES"
	CommissionRoleOperator         CommissionPersonnelRole       = "OPERATOR"
	CommissionRoleCustomerService  CommissionPersonnelRole       = "CUSTOMER_SERVICE"
	CommissionBasisRealizedProfit  CommissionCalculationBasis    = "REALIZED_PROFIT"
	CommissionBasisRealizedRevenue CommissionCalculationBasis    = "REALIZED_REVENUE"
	CommissionCalculationVersion                                 = "CUSTOMER_REALIZED_PROFIT_V4"
	CommissionAdjustmentIncrease   CommissionAdjustmentDirection = "INCREASE"
	CommissionAdjustmentDecrease   CommissionAdjustmentDirection = "DECREASE"
	cnyCurrency                                                  = "CNY"
)

type CommissionEmployeeOption struct {
	ID          uuid.UUID
	DisplayName string
}
type FinanceCommissionRuleAssignment struct {
	ID, OrganizationID, RuleID, EmployeeID uuid.UUID
	EmployeeName                           string
	EffectiveFrom                          string
	EffectiveTo                            *string
	CancelledAt, TerminatedAt              *time.Time
	CancelledBy, TerminatedBy              *uuid.UUID
	CreatedBy                              uuid.UUID
	CreatedAt, UpdatedAt                   time.Time
}

type FinanceCommissionRule struct {
	ID, OrganizationID               uuid.UUID
	Name                             string
	OrganizationName                 string
	PersonnelRole                    CommissionPersonnelRole
	CalculationBasis                 CommissionCalculationBasis
	RatePercent                      decimal.Decimal
	EffectiveFrom, EffectiveTo, Note *string
	Enabled                          bool
	// LegacyReadOnly 标记迁移停用的无分配旧角色规则：历史只读，只能复制为
	// 新方案，禁止重新启用或补挂员工。
	LegacyReadOnly bool
	// Assignments 是未取消分配段投影（当前/未来名单与已终止历史段），
	// 由仓储随方案加载；多选只是批量写入的表现，不在方案上存员工 ID 数组。
	Assignments          []*FinanceCommissionRuleAssignment
	Version              uint64
	CreatedAt, UpdatedAt time.Time
}
type CommissionRuleFilter struct {
	Page, PageSize int
	Keyword        string
	PersonnelRole  CommissionPersonnelRole
	Enabled        *bool
	// EmployeeID 按适用员工过滤：只返回该员工存在未取消分配的方案。
	EmployeeID uuid.UUID
}
type CommissionRuleListResult struct {
	Items []*FinanceCommissionRule
	Total int64
}
type CreateCommissionRuleInput struct {
	Name                             string
	PersonnelRole                    CommissionPersonnelRole
	CalculationBasis                 CommissionCalculationBasis
	RatePercent                      decimal.Decimal
	EffectiveFrom, EffectiveTo, Note *string
	Enabled                          bool
	// EmployeeIDs 是初始适用员工：启用方案至少一名；草稿可空。仓储在事务内
	// 锁定成员关系后写入初始分配段（起始日等于方案起始日，终止日跟随方案）。
	EmployeeIDs []uuid.UUID
	// Today 是服务端统一财务业务日期（YYYY-MM-DD）；为空时由用例按当前时刻
	// 换算，保证「当天或未来」判定不依赖浏览器时区。
	Today string
}
type UpdateCommissionRuleInput struct {
	ID uuid.UUID
	CreateCommissionRuleInput
	ExpectedVersion uint64
}

// CommissionRuleEmployeeChange 描述方案名单的批量增删：ExpectedVersion 防并发
// 覆盖；ChangeEffectiveDate 对已生效方案必填且只允许当天或未来，未生效方案可
// 省略（新增默认从方案起始日或当天开始，移除默认从当天起算）。
type CommissionRuleEmployeeChange struct {
	RuleID              uuid.UUID
	EmployeeIDs         []uuid.UUID
	ExpectedVersion     uint64
	ChangeEffectiveDate string
	Today               string
}

// CopyCommissionRuleInput 描述【复制为新方案】：新方案以当天或未来日期生效，
// 可同时调整身份、口径、比例与名单；源方案终止日在同一事务内衔接为新方案
// 生效日前一日，保证新旧区间无缝不重叠。
type CopyCommissionRuleInput struct {
	SourceRuleID      uuid.UUID
	Name              string
	PersonnelRole     CommissionPersonnelRole
	CalculationBasis  CommissionCalculationBasis
	RatePercent       decimal.Decimal
	EffectiveFrom     string
	EffectiveTo, Note *string
	EmployeeIDs       []uuid.UUID
	Today             string
}

type CommissionRepo interface {
	ListEmployeesScoped(context.Context, []uuid.UUID, SelectorListOptions) (*PagedList[*CommissionEmployeeOption], error)
	ListRulesScoped(context.Context, []uuid.UUID, CommissionRuleFilter) (*CommissionRuleListResult, error)
	GetRuleScoped(context.Context, []uuid.UUID, uuid.UUID) (*FinanceCommissionRule, error)
	CreateRule(context.Context, uuid.UUID, uuid.UUID, *FinanceCommissionRule, *AuditEvent) (*FinanceCommissionRule, error)
	UpdateRule(context.Context, uuid.UUID, UpdateCommissionRuleInput, *AuditEvent) (*FinanceCommissionRule, error)
	AssignRuleEmployees(context.Context, uuid.UUID, uuid.UUID, CommissionRuleEmployeeChange, *AuditEvent) (*FinanceCommissionRule, error)
	RemoveRuleEmployees(context.Context, uuid.UUID, uuid.UUID, CommissionRuleEmployeeChange, *AuditEvent) (*FinanceCommissionRule, error)
	CopyRule(context.Context, uuid.UUID, uuid.UUID, CopyCommissionRuleInput, *FinanceCommissionRule, *AuditEvent, *AuditEvent) (*FinanceCommissionRule, error)
}
