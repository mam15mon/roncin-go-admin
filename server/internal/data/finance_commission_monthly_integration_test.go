package data

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/auditlog"
	"github.com/shopspring/decimal"
)

func TestCommissionMonthlyManualLifecyclePostgres(t *testing.T) {
	d, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	ctx := context.Background()
	org, e := d.db.Organization.Create().SetCode("MONTH-" + uuid.NewString()).SetName("月度提成测试").SetKind("company").SetBaseCurrency("CNY").Save(ctx)
	if e != nil {
		t.Fatal(e)
	}
	employee, e := d.db.User.Create().SetDisplayName("月度员工").Save(ctx)
	if e != nil {
		t.Fatal(e)
	}
	reviewer := d.db.User.Create().SetDisplayName("财务审批人").SaveX(ctx)
	payer := d.db.User.Create().SetDisplayName("财务发放人").SaveX(ctx)
	_, e = d.db.Membership.Create().SetOrganizationID(org.ID).SetUserID(employee.ID).SetEnabled(true).Save(ctx)
	if e != nil {
		t.Fatal(e)
	}
	r := NewFinanceCommissionApplicationRepo(d).(*financeCommissionApplicationRepo)
	s := biz.WorkbenchScope{OrganizationID: org.ID, UserID: employee.ID, Today: "2026-11-20", Now: time.Now(), CanOperateBusiness: true}
	rewardKey := uuid.NewString()
	reward, e := r.CreateManual(ctx, org.ID, employee.ID, employee.ID, "INCREASE", decimal.NewFromInt(100), "额外奖励", rewardKey)
	if e != nil {
		t.Fatal(e)
	}
	replayed, e := r.CreateManual(ctx, org.ID, employee.ID, employee.ID, "INCREASE", decimal.NewFromInt(100), "额外奖励", rewardKey)
	if e != nil || replayed.ID != reward.ID || !replayed.CanDelete {
		t.Fatalf("奖惩重试应返回原记录及删除能力，得到 %+v / %v", replayed, e)
	}
	estimate, e := r.Estimate(ctx, s, "2026-10-31")
	if e != nil {
		t.Fatal(e)
	}
	if !estimate.TotalCommissionAmount.Equal(decimal.NewFromInt(100)) {
		t.Fatalf("预估=%s", estimate.TotalCommissionAmount)
	}
	a, e := r.Submit(ctx, s)
	if e != nil {
		t.Fatal(e)
	}
	if e = r.DeleteManual(ctx, []uuid.UUID{org.ID}, employee.ID, reward.ID, 1); e == nil {
		t.Fatal("申请占用奖惩不能删除")
	}
	s.Today = "2026-12-20"
	if _, e = r.Submit(ctx, s); e == nil {
		t.Fatal("已申请奖惩不可重复纳入")
	}
	if e = r.DeleteApplication(ctx, s, a.ID, a.Version); e != nil {
		t.Fatal(e)
	}
	a, e = r.Submit(ctx, s)
	if e != nil {
		t.Fatal(e)
	}
	pending, e := r.GetForOrganization(ctx, []uuid.UUID{org.ID}, a.ID)
	if e != nil {
		t.Fatal(e)
	}
	if app := pending.Application; app.SubmittedByName != employee.DisplayName || app.DecidedByName != nil || app.PaidByName != nil {
		t.Fatalf("待审批申请的操作人投影错误: %+v", app)
	}
	approved, e := r.Approve(ctx, []uuid.UUID{org.ID}, reviewer.ID, a.ID, a.Version)
	if e != nil {
		t.Fatal(e)
	}
	if e = r.DeleteApplication(ctx, s, a.ID, approved.Version); e == nil {
		t.Fatal("批准申请不可删除")
	}
	if e = r.MarkPaid(ctx, []uuid.UUID{org.ID}, payer.ID, map[uuid.UUID]uint64{a.ID: approved.Version}); e != nil {
		t.Fatal(e)
	}
	paid, e := r.GetForOrganization(ctx, []uuid.UUID{org.ID}, a.ID)
	if e != nil {
		t.Fatal(e)
	}
	if app := paid.Application; app.SubmittedByName != employee.DisplayName ||
		app.DecidedByName == nil || *app.DecidedByName != reviewer.DisplayName ||
		app.PaidByName == nil || *app.PaidByName != payer.DisplayName {
		t.Fatalf("已发放申请的操作人投影错误: %+v", app)
	}
	if _, e = r.GetForOrganization(ctx, []uuid.UUID{uuid.New()}, a.ID); !errors.Is(e, biz.ErrCommissionApplicationNotFound) {
		t.Fatalf("跨公司不得读取操作人姓名: %v", e)
	}
	detail, e := r.GetMyApplication(ctx, s, a.ID)
	if e != nil {
		t.Fatal(e)
	}
	if detail.Application.Status != biz.CommissionApplicationPaid {
		t.Fatalf("状态=%s", detail.Application.Status)
	}
	if e = r.MarkPaid(ctx, []uuid.UUID{org.ID}, employee.ID, map[uuid.UUID]uint64{a.ID: approved.Version}); e == nil {
		t.Fatal("旧版本不得重复发放")
	}
	unused, e := r.CreateManual(ctx, org.ID, employee.ID, employee.ID, "INCREASE", decimal.NewFromInt(10), "待撤销奖励", uuid.NewString())
	if e != nil {
		t.Fatal(e)
	}
	if e = d.db.User.UpdateOneID(employee.ID).SetEnabled(false).Exec(ctx); e != nil {
		t.Fatal(e)
	}
	if e = r.DeleteManual(ctx, []uuid.UUID{org.ID}, employee.ID, unused.ID, unused.Version); e != nil {
		t.Fatalf("应能删除停用员工尚未纳入申请的奖惩：%v", e)
	}
}

func TestCommissionMonthlyNegativeAndRejectedReleasePostgres(t *testing.T) {
	d, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	ctx := context.Background()
	o, e := d.db.Organization.Create().SetCode("NEG-" + uuid.NewString()).SetName("负额提成测试").SetKind("company").SetBaseCurrency("CNY").Save(ctx)
	if e != nil {
		t.Fatal(e)
	}
	u, e := d.db.User.Create().SetDisplayName("负额员工").Save(ctx)
	if e != nil {
		t.Fatal(e)
	}
	if _, e = d.db.Membership.Create().SetUserID(u.ID).SetOrganizationID(o.ID).Save(ctx); e != nil {
		t.Fatal(e)
	}
	r := NewFinanceCommissionApplicationRepo(d).(*financeCommissionApplicationRepo)
	scope := biz.WorkbenchScope{OrganizationID: o.ID, UserID: u.ID, Today: "2026-11-20", Now: time.Now(), CanOperateBusiness: true}
	_, e = r.CreateManual(ctx, o.ID, u.ID, u.ID, "DECREASE", decimal.NewFromInt(20), "处罚", uuid.NewString())
	if e != nil {
		t.Fatal(e)
	}
	if _, e = r.Submit(ctx, scope); e == nil {
		t.Fatal("负总额不可申请")
	}
	if count := d.db.FinanceCommissionApplication.Query().CountX(ctx); count != 0 {
		t.Fatal("失败不留申请")
	}
	_, e = r.CreateManual(ctx, o.ID, u.ID, u.ID, "INCREASE", decimal.NewFromInt(100), "奖励", uuid.NewString())
	if e != nil {
		t.Fatal(e)
	}
	a, e := r.Submit(ctx, scope)
	if e != nil {
		t.Fatal(e)
	}
	rejected, e := r.Reject(ctx, []uuid.UUID{o.ID}, u.ID, a.ID, a.Version, "请重算")
	if e != nil {
		t.Fatal(e)
	}
	if _, e = r.Resubmit(ctx, scope, a.ID, a.Version); !errors.Is(e, biz.ErrCommissionApplicationStatusConflict) {
		t.Fatalf("重提必须校验驳回后的版本: %v", e)
	}
	if _, e := r.CreateManual(ctx, o.ID, u.ID, u.ID, "DECREASE", decimal.NewFromInt(100), "追加处罚", uuid.NewString()); e != nil {
		t.Fatal(e)
	}
	scope.Today = "2026-12-20"
	if _, e = r.Resubmit(ctx, scope, a.ID, rejected.Version); !errors.Is(e, biz.ErrCommissionApplicationNegative) {
		t.Fatalf("重算合计为负时应拒绝重提: %v", e)
	}
	oldDetail, e := r.GetMyApplication(ctx, scope, a.ID)
	if e != nil {
		t.Fatal(e)
	}
	if oldDetail.Application.Status != biz.CommissionApplicationRejected || oldDetail.Application.Version != rejected.Version || len(oldDetail.Lines) != 2 {
		t.Fatalf("重提失败应保留原申请和明细: %+v", oldDetail)
	}
	reward, e := r.CreateManual(ctx, o.ID, u.ID, u.ID, "INCREASE", decimal.NewFromInt(30), "追加奖励", uuid.NewString())
	if e != nil {
		t.Fatal(e)
	}
	if _, e = r.PreviewResubmission(ctx, scope, a.ID, a.Version); !errors.Is(e, biz.ErrCommissionApplicationStatusConflict) {
		t.Fatalf("重提预览应拒绝过期版本: %v", e)
	}
	otherEmployee := scope
	otherEmployee.UserID = uuid.New()
	if _, e = r.PreviewResubmission(ctx, otherEmployee, a.ID, rejected.Version); !errors.Is(e, biz.ErrCommissionApplicationNotFound) {
		t.Fatalf("重提预览不得读取他人申请: %v", e)
	}
	preview, e := r.PreviewResubmission(ctx, scope, a.ID, rejected.Version)
	if e != nil || preview.CoverageTo != a.CoverageTo || !preview.TotalCommissionAmount.Equal(decimal.NewFromInt(10)) || len(preview.Lines) != 4 {
		t.Fatalf("跨月重提预览应使用原截止日，并纳入原单奖惩及新奖惩: %+v / %v", preview, e)
	}
	if persisted := d.db.FinanceCommissionApplicationLine.Query().CountX(ctx); persisted != 2 {
		t.Fatalf("重提预览不得修改原明细，得到 %d 行", persisted)
	}
	b, e := r.Resubmit(ctx, scope, a.ID, rejected.Version)
	if e != nil {
		t.Fatal(e)
	}
	if b.ID != a.ID || b.Version != rejected.Version+1 || b.Status != biz.CommissionApplicationPendingReview ||
		b.ApplicationMonth != a.ApplicationMonth || b.CoverageTo != a.CoverageTo ||
		!b.SubmittedAt.Equal(oldDetail.Application.SubmittedAt) || b.SubmittedBy != oldDetail.Application.SubmittedBy ||
		b.DecisionReason == nil || *b.DecisionReason != "请重算" ||
		!b.TotalCommissionAmount.Equal(decimal.NewFromInt(10)) {
		t.Fatalf("重提应保留 ID、首次提交及驳回记录，并重算金额: %+v", b)
	}
	if _, e = r.Resubmit(ctx, scope, a.ID, b.Version); !errors.Is(e, biz.ErrCommissionApplicationStatusConflict) {
		t.Fatalf("待审批申请不得重提: %v", e)
	}
	if _, e = r.Approve(ctx, []uuid.UUID{o.ID}, u.ID, a.ID, rejected.Version); !errors.Is(e, biz.ErrCommissionApplicationStatusConflict) {
		t.Fatalf("重提后旧审批版本应冲突: %v", e)
	}
	approved, e := r.Approve(ctx, []uuid.UUID{o.ID}, u.ID, a.ID, b.Version)
	if e != nil {
		t.Fatal(e)
	}
	if e = r.MarkPaid(ctx, []uuid.UUID{o.ID}, u.ID, map[uuid.UUID]uint64{a.ID: approved.Version}); e != nil {
		t.Fatal(e)
	}
	detail, e := r.GetMyApplication(ctx, scope, a.ID)
	if e != nil {
		t.Fatal(e)
	}
	if detail.Application.ID != a.ID || detail.Application.Status != biz.CommissionApplicationPaid ||
		detail.Application.Version != 5 || d.db.FinanceCommissionApplication.Query().CountX(ctx) != 1 || len(detail.Lines) != 4 {
		t.Fatalf("原 ID 应可查询已发放的唯一申请及新明细: %+v", detail)
	}
	foundReward := false
	for _, item := range detail.Lines {
		if item.ManualAdjustmentID != nil && *item.ManualAdjustmentID == reward.ID {
			foundReward = true
		}
	}
	if !foundReward {
		t.Fatal("重提应纳入后来登记的奖惩")
	}
	logs := d.db.AuditLog.Query().
		Where(auditlog.ResourceTypeEQ("finance_commission_application"), auditlog.ResourceIDEQ(a.ID.String())).
		Order(auditlog.ByCreatedAt(), auditlog.ByID()).AllX(ctx)
	actions := []string{"submit", "reject", "resubmit", "approve", "pay"}
	if len(logs) != len(actions) {
		t.Fatalf("原 ID 应有五条审计记录，实际 %d", len(logs))
	}
	for i, action := range actions {
		entry := logs[i]
		var details map[string]string
		if e := json.Unmarshal(entry.Details, &details); e != nil {
			t.Fatal(e)
		}
		if entry.Action != "finance.commission_application."+action || details["version"] != strconv.Itoa(i+1) {
			t.Fatalf("原 ID 审计事件或版本错误: %+v / %v", entry, details)
		}
		if action == "reject" && details["decision_reason"] != "请重算" {
			t.Fatalf("审计未保留驳回原因: %v", details)
		}
		if action == "resubmit" && (details["previous_version"] != "2" || details["previous_decision_reason"] != "请重算") {
			t.Fatalf("重提审计未关联驳回版本与原因: %v", details)
		}
	}
}

func TestCommissionMonthlyDeletedCollectionsProduceNegativeDeltaPostgres(t *testing.T) {
	f := newWorkbenchIntegrationFixture(t)
	ctx := context.Background()
	f.addAttribution(f.actorID, biz.CommissionRoleSales)
	plan := f.newRule("累计利润", biz.CommissionRoleSales, "10", "2026-01-01", nil)
	f.assign(plan.ID, f.actorID, "2026-01-01", nil)
	r := NewFinanceCommissionApplicationRepo(f.data).(*financeCommissionApplicationRepo)
	scope := biz.WorkbenchScope{OrganizationID: f.organizationID, UserID: f.actorID, Today: "2026-09-20", Now: time.Now(), CanOperateBusiness: true}
	a, e := r.Submit(ctx, scope)
	if e != nil {
		t.Fatal(e)
	}
	if !a.TotalCommissionAmount.Equal(decimal.NewFromInt(24)) {
		t.Fatalf("首次应得24，实际%s", a.TotalCommissionAmount)
	}
	if _, e = r.Approve(ctx, []uuid.UUID{f.organizationID}, f.actorID, a.ID, a.Version); e != nil {
		t.Fatal(e)
	}
	f.data.db.FinanceVerificationAllocation.Delete().ExecX(ctx)
	f.data.db.FinanceVerification.DeleteOneID(f.verificationID).ExecX(ctx)
	estimate, e := r.Estimate(ctx, scope, "2026-09-30")
	if e != nil {
		t.Fatal(e)
	}
	if !estimate.TotalCommissionAmount.Equal(decimal.NewFromInt(-24)) || len(estimate.Lines) != 1 {
		t.Fatalf("无回款已申请订单应为-24: %#v", estimate)
	}
	scope.Today = "2026-10-20"
	if _, e = r.Submit(ctx, scope); e == nil {
		t.Fatal("负差额须留待以后抵扣")
	}
	if _, e = r.CreateManual(ctx, f.organizationID, f.actorID, f.actorID, "INCREASE", decimal.NewFromInt(30), "补发奖励", uuid.NewString()); e != nil {
		t.Fatal(e)
	}
	next, e := r.Submit(ctx, scope)
	if e != nil {
		t.Fatal(e)
	}
	if !next.TotalCommissionAmount.Equal(decimal.NewFromInt(6)) {
		t.Fatalf("差额抵扣后应为6: %s", next.TotalCommissionAmount)
	}
}

func TestCommissionMonthlyDifferentMonthConcurrentReservationPostgres(t *testing.T) {
	d, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	ctx := context.Background()
	o := d.db.Organization.Create().SetCode("CON-" + uuid.NewString()).SetName("并发提成").SetKind("company").SetBaseCurrency("CNY").SaveX(ctx)
	u := d.db.User.Create().SetDisplayName("并发员工").SaveX(ctx)
	d.db.Membership.Create().SetUserID(u.ID).SetOrganizationID(o.ID).SaveX(ctx)
	r := NewFinanceCommissionApplicationRepo(d).(*financeCommissionApplicationRepo)
	if _, e := r.CreateManual(ctx, o.ID, u.ID, u.ID, "INCREASE", decimal.NewFromInt(100), "单份奖励", uuid.NewString()); e != nil {
		t.Fatal(e)
	}
	start := make(chan struct{})
	results := make(chan error, 2)
	for _, today := range []string{"2026-11-20", "2026-12-20"} {
		go func(today string) {
			<-start
			_, e := r.Submit(ctx, biz.WorkbenchScope{OrganizationID: o.ID, UserID: u.ID, Today: today, Now: time.Now(), CanOperateBusiness: true})
			results <- e
		}(today)
	}
	close(start)
	success := 0
	for range 2 {
		if e := <-results; e == nil {
			success++
		}
	}
	if success != 1 {
		t.Fatalf("同份奖励只允许一个月份占用，成功%d", success)
	}
	if count := d.db.FinanceCommissionApplicationLine.Query().CountX(ctx); count != 1 {
		t.Fatalf("申请明细=%d", count)
	}
}
