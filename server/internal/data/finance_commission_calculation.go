package data

import (
	"context"
	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	rule "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecommissionrule"
	assignment "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecommissionruleassignment"
)

type commissionCalculationStore struct {
	rules *ent.FinanceCommissionRuleClient
}

func commissionStoreFromClient(c *ent.Client) commissionCalculationStore {
	return commissionCalculationStore{rules: c.FinanceCommissionRule}
}
func resolveCommissionRuleForDate(ctx context.Context, store commissionCalculationStore, org, employeeID uuid.UUID, personnelRole biz.CommissionPersonnelRole, commissionDate string, lock bool) (*ent.FinanceCommissionRule, *ent.FinanceCommissionRuleAssignment, error) {
	if commissionDate == "" {
		return nil, nil, biz.ErrCommissionRuleNotResolved
	}
	q := store.rules.Query().Where(
		rule.OrganizationIDEQ(org),
		rule.EnabledEQ(true),
		rule.PersonnelRoleEQ(rule.PersonnelRole(personnelRole)),
	).WithAssignments(func(aq *ent.FinanceCommissionRuleAssignmentQuery) {
		aq.Where(assignment.EmployeeIDEQ(employeeID), assignment.CancelledAtIsNil())
	}).Order(rule.ByID())
	if lock {
		q.ForUpdate()
	}
	rules, err := q.All(ctx)
	if err != nil {
		return nil, nil, err
	}
	var (
		hitRule       *ent.FinanceCommissionRule
		hitAssignment *ent.FinanceCommissionRuleAssignment
	)
	for _, ruleItem := range rules {
		if (ruleItem.EffectiveFrom != nil && commissionDate < *ruleItem.EffectiveFrom) || (ruleItem.EffectiveTo != nil && commissionDate > *ruleItem.EffectiveTo) {
			continue
		}
		for _, seg := range ruleItem.Edges.Assignments {
			if commissionDate < seg.EffectiveFrom || (seg.EffectiveTo != nil && commissionDate > *seg.EffectiveTo) {
				continue
			}
			if hitRule != nil {
				// 同员工同身份在同一归属日期命中多个方案：数据异常或并发窗口，
				// 拒绝生成而不是静默选择。
				return nil, nil, biz.ErrCommissionRuleNotResolved
			}
			hitRule, hitAssignment = ruleItem, seg
		}
	}
	if hitRule == nil {
		return nil, nil, biz.ErrCommissionRuleNotResolved
	}
	return hitRule, hitAssignment, nil
}
func optionalStringValue(value *string) string {
	if value == nil {
		return ""
	}
	return *value
}
func sameUUIDSet(a, b []uuid.UUID) bool {
	a = uniqueSortedUUIDs(a)
	b = uniqueSortedUUIDs(b)
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}
