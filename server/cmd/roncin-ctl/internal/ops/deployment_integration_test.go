package ops

import (
	"bytes"
	"strings"
	"testing"
)

func TestInitBranchesAndIndustrySeeds(t *testing.T) {
	for _, tc := range []struct {
		name, codes, branchSummary string
		args                       []string
		grants                     int
	}{
		{name: "默认仅初始化系统工作台", branchSummary: "启用分公司：0 家", grants: 1},
		{name: "显式补齐默认分公司", args: []string{"-with-branches"}, codes: "BJ,CD", branchSummary: "启用分公司：2 家（BJ、CD）", grants: 3},
	} {
		t.Run(tc.name, func(t *testing.T) {
			db, source := newBootstrapTestDatabase(t)
			t.Setenv("DATABASE_SOURCE", source)
			t.Setenv("BOOTSTRAP_ADMIN_USERNAME", "ops.initial")
			t.Setenv("BOOTSTRAP_ADMIN_DISPLAY_NAME", "运维初始管理员")
			t.Setenv("BOOTSTRAP_ADMIN_PASSWORD", "test-password-only-12345")
			t.Setenv("BOOTSTRAP_ORGANIZATION_CODE", "SYSTEM")
			t.Setenv("BOOTSTRAP_ORGANIZATION_NAME", "系统管理")

			var out bytes.Buffer
			if err := Run(t.Context(), append([]string{"init"}, tc.args...), &out, &out); err != nil {
				t.Fatalf("初始化失败: %v\n%s", err, out.String())
			}
			if !strings.Contains(out.String(), tc.branchSummary) ||
				!strings.Contains(out.String(), "初始管理员：ops.initial（启用）") ||
				strings.Count(out.String(), "最新\n") != 6 {
				t.Fatalf("体检摘要不符\n%s", out.String())
			}

			var codes string
			var grants, seedRuns int
			err := db.QueryRowContext(t.Context(), `SELECT
				(SELECT coalesce(string_agg(code, ',' ORDER BY code), '') FROM organizations WHERE kind='company'),
				(SELECT count(*) FROM role_assignments a
					JOIN roles r ON r.id=a.role_id AND r.code='administrator'
					JOIN memberships m ON m.id=a.membership_id AND m.organization_id=r.organization_id
					JOIN users u ON u.id=m.user_id AND u.is_bootstrap_admin AND u.username='ops.initial'),
				(SELECT count(*) FROM industry_reference_sync_runs)`).Scan(&codes, &grants, &seedRuns)
			if err != nil || codes != tc.codes || grants != tc.grants || seedRuns != 6 {
				t.Fatalf("实际分公司=%q、管理员绑定=%d、种子同步=%d，错误=%v", codes, grants, seedRuns, err)
			}
		})
	}
}
