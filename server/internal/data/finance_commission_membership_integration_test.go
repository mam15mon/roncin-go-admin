package data

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	ruleent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecommissionrule"
	membershipent "github.com/roncin/roncin-go-admin/server/internal/data/ent/membership"
	"github.com/shopspring/decimal"
)

func TestCommissionCompanySubtreeEmployeePostgres(t *testing.T) {
	f := newWorkbenchIntegrationFixture(t)
	ctx := context.Background()
	company := f.organizationID
	department := f.data.db.Organization.Create().SetCode("CC-DEP").SetName("提成部门").SetKind("department").SetParentID(company).SaveX(ctx)
	team := f.data.db.Organization.Create().SetCode("CC-TEAM").SetName("提成团队").SetKind("team").SetParentID(department.ID).SaveX(ctx)
	disabledDept := f.data.db.Organization.Create().SetCode("CC-DISABLED").SetName("停用部门").SetKind("department").
		SetParentID(company).SetEnabled(false).SaveX(ctx)
	disabledBranch := f.data.db.Organization.Create().SetCode("CC-DISABLED-TEAM").SetName("停用分支下团队").SetKind("team").
		SetParentID(disabledDept.ID).SaveX(ctx)
	foreignCompany := f.data.db.Organization.Create().SetCode("CC-OTHER").SetName("其他公司").SetKind("company").SetBaseCurrency("CNY").SaveX(ctx)
	foreignDept := f.data.db.Organization.Create().SetCode("CC-OTHER-DEP").SetName("其他公司部门").SetKind("department").SetParentID(foreignCompany.ID).SaveX(ctx)
	employee := f.data.db.User.Create().SetDisplayName("提成员工").SaveX(ctx)
	teamMembership := f.data.db.Membership.Create().SetUserID(employee.ID).SetOrganizationID(team.ID).SaveX(ctx)
	f.data.db.Membership.Create().SetUserID(employee.ID).SetOrganizationID(department.ID).SetEnabled(false).SaveX(ctx)
	// 其他公司、停用组织分支及停用成员关系均不应成为当前公司资格。
	for i, orgID := range []uuid.UUID{foreignDept.ID, disabledBranch.ID, department.ID} {
		ineligible := f.data.db.User.Create().SetDisplayName("提成员工候选外").SaveX(ctx)
		f.data.db.Membership.Create().SetUserID(ineligible.ID).SetOrganizationID(orgID).SetEnabled(i != 2).SaveX(ctx)
	}

	commission := biz.NewCommissionUsecase(NewCommissionRepo(f.data), nil, nil)
	candidates, err := commission.ListEmployeesScoped(ctx, []uuid.UUID{company}, biz.SelectorListOptions{
		Page: 1, PageSize: 20, Keyword: "提成员工",
	})
	if err != nil || candidates.Total != 1 || len(candidates.Items) != 1 || candidates.Items[0].ID != employee.ID {
		t.Fatalf("候选应仅包含可用子树员工: %+v / %v", candidates, err)
	}
	plan := f.newRule("部门员工销售方案", biz.CommissionRoleSales, "10", "2026-08-01", nil)
	updated, err := commission.AssignRuleEmployees(ctx, company, f.actorID, biz.CommissionRuleEmployeeChange{
		RuleID: plan.ID, EmployeeIDs: []uuid.UUID{employee.ID}, ExpectedVersion: 1,
		Today: "2026-08-01", ChangeEffectiveDate: "2026-08-01",
	})
	if err != nil {
		t.Fatal(err)
	}
	segment := assignmentSegment(updated, employee.ID)
	if segment == nil || segment.OrganizationID != company {
		t.Fatalf("子树员工分配必须记在公司: %+v", segment)
	}
	f.addAttribution(employee.ID, biz.CommissionRoleSales)
	applications := NewFinanceCommissionApplicationRepo(f.data)
	reward, err := applications.CreateManual(ctx, company, f.actorID, employee.ID, "INCREASE", decimal.NewFromInt(10), "团队奖金", uuid.NewString())
	if err != nil || reward.OrganizationID != company {
		t.Fatalf("公司应能为团队员工登记奖惩: %+v / %v", reward, err)
	}
	scope := biz.WorkbenchScope{OrganizationID: company, UserID: employee.ID, Today: "2026-09-20", Now: time.Now(), CanOperateBusiness: true}
	pending, err := applications.Submit(ctx, scope)
	if err != nil {
		t.Fatal(err)
	}
	if pending.OrganizationID != company || pending.LineCount != 2 || !pending.TotalCommissionAmount.Equal(decimal.NewFromInt(34)) {
		t.Fatalf("团队员工申请应纳入订单提成 24 和奖励 10: %+v", pending)
	}
	if _, err := applications.Approve(ctx, []uuid.UUID{foreignCompany.ID}, f.actorID, pending.ID, pending.Version); !errors.Is(err, biz.ErrCommissionApplicationNotFound) {
		t.Fatalf("其他公司不可审批该申请: %v", err)
	}
	approved, err := applications.Approve(ctx, []uuid.UUID{company}, f.actorID, pending.ID, pending.Version)
	if err != nil || approved.Status != biz.CommissionApplicationApproved {
		t.Fatalf("公司应能批准团队员工申请: %+v / %v", approved, err)
	}
	if count := f.data.db.Membership.Query().Where(membershipent.UserIDEQ(employee.ID), membershipent.OrganizationIDEQ(company)).CountX(ctx); count != 0 {
		t.Fatalf("提成流程不应创建公司直属成员关系，实际 %d 条", count)
	}
	f.data.db.Membership.Create().SetUserID(employee.ID).SetOrganizationID(foreignDept.ID).SaveX(ctx)
	_, err = NewAdminRepo(f.data).UpdateUserMembership(ctx, &biz.AdminUserMembership{
		ID: teamMembership.ID, UserID: employee.ID, Enabled: false,
	}, nil, &biz.AuditEvent{Action: "test.membership.disable", Result: "success"})
	if err == nil || !strings.Contains(err.Error(), "部门员工销售方案") {
		t.Fatalf("停用公司子树内最后一个有效成员关系前须先终止公司方案: %v", err)
	}
}

// 在方案锁上暂停分配事务，并等月度申请进入锁等待后再释放。旧锁序下分配的
// 员工外键会等待申请持有的 User 锁，申请又在等待分配持有的 Membership 锁。
func TestCommissionAssignmentAndMonthlySubmitLockOrderPostgres(t *testing.T) {
	f := newCommissionRuleAssignmentFixture(t)
	ctx, cancel := context.WithTimeout(f.ctx(), 20*time.Second)
	defer cancel()
	employee := f.employees[0]
	today := f.today
	plan := f.createRule("并发方案", biz.CommissionRoleSales, &today, nil, true, []uuid.UUID{f.employees[1]})
	applications := NewFinanceCommissionApplicationRepo(f.data)
	_, err := applications.CreateManual(ctx, f.orgID, f.actorID, employee, "INCREASE", decimal.NewFromInt(10), "并发申请奖励", uuid.NewString())
	if err != nil {
		t.Fatal(err)
	}

	assigned := make(chan error, 1)
	submitted := make(chan error, 1)
	var blockedQuery string
	err = f.data.WithTx(ctx, func(tx *ent.Tx) error {
		if _, err := tx.FinanceCommissionRule.Query().Where(ruleent.IDEQ(plan.ID)).ForUpdate().Only(ctx); err != nil {
			return err
		}
		go func() {
			_, err := f.usecase.AssignRuleEmployees(ctx, f.orgID, f.actorID, biz.CommissionRuleEmployeeChange{
				RuleID: plan.ID, EmployeeIDs: []uuid.UUID{employee}, ExpectedVersion: plan.Version,
				Today: today, ChangeEffectiveDate: today,
			})
			assigned <- err
		}()
		assignmentPID, _, err := waitForCommissionBlockedQuery(ctx, f.data.sqlDB, 0)
		if err != nil {
			return err
		}
		go func() {
			_, err := applications.Submit(ctx, biz.WorkbenchScope{OrganizationID: f.orgID, UserID: employee, Today: today, Now: time.Now(), CanOperateBusiness: true})
			submitted <- err
		}()
		_, blockedQuery, err = waitForCommissionBlockedQuery(ctx, f.data.sqlDB, assignmentPID)
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := <-assigned; err != nil {
		t.Errorf("分配事务失败: %v", err)
	}
	if err := <-submitted; err != nil {
		t.Errorf("月度申请事务失败: %v", err)
	}
	if !strings.Contains(blockedQuery, `FROM "users"`) {
		t.Fatalf("并发申请应在 User 锁处等待分配，实际查询: %s", blockedQuery)
	}
}

// 未指定阻塞者时，仅观察当前隔离 Schema 的方案表。
func waitForCommissionBlockedQuery(ctx context.Context, db *sql.DB, blockerPID int) (int, string, error) {
	ticker := time.NewTicker(10 * time.Millisecond)
	defer ticker.Stop()
	for {
		var pid int
		var query string
		err := db.QueryRowContext(ctx, `SELECT a.pid, a.query FROM pg_stat_activity a
WHERE a.wait_event_type = 'Lock' AND ($1 = ANY(pg_blocking_pids(a.pid)) OR ($1 = 0 AND EXISTS (
  SELECT 1 FROM pg_locks l WHERE l.pid = a.pid AND l.relation = 'finance_commission_rules'::regclass
)))`, blockerPID).Scan(&pid, &query)
		if err == nil {
			return pid, query, nil
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return 0, "", err
		}
		select {
		case <-ctx.Done():
			return 0, "", fmt.Errorf("等待 PostgreSQL 锁竞争超时: %w", ctx.Err())
		case <-ticker.C:
		}
	}
}
