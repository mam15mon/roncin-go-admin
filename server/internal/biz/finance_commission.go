package biz

import (
	"context"
	"github.com/go-kratos/kratos/v3/errors"
	"github.com/google/uuid"
	financev1 "github.com/roncin/roncin-go-admin/server/api/finance/v1"
	"strings"
	"time"
	"unicode/utf8"
)

var (
	ErrCommissionInvalid                       = errors.BadRequest("FINANCE_COMMISSION_INVALID", "提成参数不合法")
	ErrCommissionSource                        = errors.Conflict("FINANCE_COMMISSION_SOURCE", "仅有效应收核销可计提，且必须存在可计算的已实现收入")
	ErrCommissionRuleNotFound                  = errors.NotFound("FINANCE_COMMISSION_RULE_NOT_FOUND", "提成规则不存在")
	ErrCommissionRuleInvalid                   = errors.BadRequest("FINANCE_COMMISSION_RULE_INVALID", "提成规则字段不合法")
	ErrCommissionRuleConflict                  = errors.Conflict(reasonFromProto(financev1.ErrorReason_ERROR_REASON_FINANCE_COMMISSION_RULE_CONFLICT), "提成规则名称已存在或版本已变化")
	ErrCommissionSnapshotUnavailable           = errors.Conflict("COMMISSION_SNAPSHOT_UNAVAILABLE", "订单经济快照不完整，请核对关联费用")
	ErrCommissionBaseCurrencyMismatch          = errors.Conflict("COMMISSION_BASE_CURRENCY_MISMATCH", "订单费用和提成使用的本位币不一致，请核对币种")
	ErrCommissionCalculationVersionUnsupported = errors.Conflict("COMMISSION_CALCULATION_VERSION_UNSUPPORTED", "提成计算版本不受支持，无法判定应付成本影响")
	// 提成方案员工分配：名单变更、区间唯一与历史只读的稳定领域错误。
	ErrCommissionRuleAssignmentInvalid       = errors.BadRequest("FINANCE_COMMISSION_RULE_ASSIGNMENT_INVALID", "提成方案员工分配参数不合法")
	ErrCommissionRuleEmployeeInvalid         = errors.Conflict("FINANCE_COMMISSION_RULE_EMPLOYEE_INVALID", "所选员工不是当前组织的有效成员")
	ErrCommissionRuleEnableNoEmployee        = errors.Conflict("FINANCE_COMMISSION_RULE_ENABLE_NO_EMPLOYEE", "启用提成方案前必须至少分配一名员工")
	ErrCommissionRuleIntervalOverlap         = errors.Conflict("FINANCE_COMMISSION_RULE_INTERVAL_OVERLAP", "同一员工同一身份在重叠期间只能属于一个启用方案")
	ErrCommissionRuleRetroactive             = errors.Conflict("FINANCE_COMMISSION_RULE_RETROACTIVE", "已生效方案的名单与区间变更只能选择当天或未来的生效日期")
	ErrCommissionRuleLockedParams            = errors.Conflict("FINANCE_COMMISSION_RULE_LOCKED_PARAMS", "方案已生效，人员身份、计提口径、比例和起始日不可原地修改，也不能停用，请复制为新方案")
	ErrCommissionRuleLegacyReadOnly          = errors.Conflict("FINANCE_COMMISSION_RULE_LEGACY_READ_ONLY", "迁移前的历史旧规则为只读，请复制为新方案后再使用")
	ErrCommissionRuleMemberAssignmentBlocked = errors.Conflict("FINANCE_COMMISSION_RULE_MEMBER_ASSIGNMENT", "员工仍有当前或未来的提成方案分配，请先终止分配后再停用成员")
	// ErrCommissionRuleNotResolved 计提自动解析失败：来源归属日期未唯一命中
	// 「已启用方案 ∩ 该员工未取消有效分配」，或员工身份与订单提成归属不匹配。
	// 财务不能把未分配给员工的方案套用到该员工，也不能用不匹配的身份绕过方案。
	ErrCommissionRuleNotResolved = errors.Conflict("FINANCE_COMMISSION_RULE_NOT_RESOLVED", "来源归属日期未唯一命中该员工该身份的有效提成方案与员工分配")
)

type CommissionUsecase struct {
	repo       CommissionRepo
	config     *OrderConfigUsecase
	transactor Transactor
}

func NewCommissionUsecase(repo CommissionRepo, config *OrderConfigUsecase, transactor Transactor) *CommissionUsecase {
	return &CommissionUsecase{repo: repo, config: config, transactor: transactor}
}
func validCommissionOrganizationIDs(organizationIDs []uuid.UUID) bool {
	if len(organizationIDs) == 0 {
		return false
	}
	seen := map[uuid.UUID]struct{}{}
	for _, id := range organizationIDs {
		if id == uuid.Nil {
			return false
		}
		if _, exists := seen[id]; exists {
			return false
		}
		seen[id] = struct{}{}
	}
	return true
}
func FinanceBusinessDate(now time.Time) string {
	return now.In(ExchangeRateBusinessLocation()).Format("2006-01-02")
}
func FinanceDateBefore(date string) string {
	parsed, err := time.ParseInLocation("2006-01-02", date, time.UTC)
	if err != nil {
		return date
	}
	return parsed.AddDate(0, 0, -1).Format("2006-01-02")
}
func CommissionClosedIntervalsOverlap(fromA, toA, fromB, toB string) bool {
	if toA != "" && fromB > toA {
		return false
	}
	if toB != "" && fromA > toB {
		return false
	}
	return true
}
func commissionRuleAudit(org, actor, id uuid.UUID, action string) *AuditEvent {
	return &AuditEvent{OrganizationID: &org, UserID: &actor, Action: action, Result: "success", ResourceType: "finance_commission_rule", ResourceID: id.String()}
}
func (u *CommissionUsecase) ListEmployeesScoped(ctx context.Context, organizationIDs []uuid.UUID, options SelectorListOptions) (*PagedList[*CommissionEmployeeOption], error) {
	options.Keyword = strings.TrimSpace(options.Keyword)
	if !validCommissionOrganizationIDs(organizationIDs) || !ValidListPagination(options.Page, options.PageSize) || utf8.RuneCountInString(options.Keyword) > 100 {
		return nil, ErrCommissionInvalid
	}
	return u.repo.ListEmployeesScoped(ctx, organizationIDs, options)
}
