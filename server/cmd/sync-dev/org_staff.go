package main

import (
	"context"
	"fmt"
	"github.com/roncin/roncin-go-admin/server/internal/data"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	membershipent "github.com/roncin/roncin-go-admin/server/internal/data/ent/membership"
	organizationent "github.com/roncin/roncin-go-admin/server/internal/data/ent/organization"
	roleent "github.com/roncin/roncin-go-admin/server/internal/data/ent/role"
	roleassignmentent "github.com/roncin/roncin-go-admin/server/internal/data/ent/roleassignment"
	userent "github.com/roncin/roncin-go-admin/server/internal/data/ent/user"
	"github.com/roncin/roncin-go-admin/server/internal/security/password"
)

func seedOrganizationAndStaff(ctx context.Context, sc *seedContext) error {
	tx := sc.tx
	// 开发全库种子后续会写员工；先按统一顺序锁全部现有用户，避免持初始用户
	// 后再等待员工，与成员批量授权的员工→初始用户顺序形成锁环。
	if _, err := tx.User.Query().Order(userent.ByID()).ForUpdate().All(ctx); err != nil {
		return err
	}
	systemWorkspace, err := tx.Organization.Query().Where(organizationent.KindEQ(organizationent.KindSystem)).Only(ctx)
	if err != nil {
		return fmt.Errorf("缺少唯一系统工作台，请先完成 bootstrap:admin 初始化: %w", err)
	}
	sc.systemWorkspace = systemWorkspace

	// 补充独立公司；公共管理工作台不作为公司父节点。
	summary, err := data.CreateDefaultBranchCompanies(ctx, tx, systemWorkspace.ID)
	if err != nil {
		return fmt.Errorf("请先完成 bootstrap:admin 初始化，再同步开发数据: %w", err)
	}
	sc.administratorProvisioning = summary

	// 开发数据明确归属北京公司，不向其他公司隐式写入。
	company, companyErr := tx.Organization.Query().Where(
		organizationent.KindEQ(organizationent.KindCompany),
		organizationent.EnabledEQ(true),
		organizationent.CodeEQ("BJ"),
	).First(ctx)
	if companyErr != nil {
		return fmt.Errorf("缺少启用的北京公司作为开发数据归属组织: %w", companyErr)
	}
	sc.company = company

	// 测试员工列表
	staffList := []struct {
		username    string
		displayName string
	}{
		{"zhangqiang", "张强 (销售经理)"},
		{"wangli", "王丽 (资深销售)"},
		{"liming", "李明 (海运操作主管)"},
		{"chenhua", "陈华 (单证客服专员)"},
		{"zhaofang", "赵芳 (财务经理)"},
		{"liumin", "刘敏 (财务结算出纳)"},
	}

	// 密码哈希要求明文 ≥12 位；此前 11 位密码令 Hash 报错被忽略后落库空哈希，
	// 全部测试账号无法密码登录。此处显式处理错误，并对存量空哈希幂等补齐。
	pwdHash, hashErr := password.Hash("Dev@12345678")
	if hashErr != nil {
		return fmt.Errorf("生成测试员工密码哈希: %w", hashErr)
	}
	for _, s := range staffList {
		u, err := tx.User.Query().Where(userent.UsernameEQ(s.username)).First(ctx)
		if err != nil && !ent.IsNotFound(err) {
			return err
		}
		if u == nil {
			created, err := tx.User.Create().
				SetUsername(s.username).
				SetDisplayName(s.displayName).
				SetPasswordHash(pwdHash).
				SetEnabled(true).
				Save(ctx)
			if err != nil {
				return fmt.Errorf("创建测试员工 %s: %w", s.username, err)
			}
			u = created
		} else if u.PasswordHash == nil || *u.PasswordHash == "" {
			// 只补齐空哈希，不覆盖开发者手动改过的密码。
			if _, updErr := tx.User.UpdateOne(u).SetPasswordHash(pwdHash).Save(ctx); updErr != nil {
				return fmt.Errorf("修复测试员工 %s 密码哈希: %w", s.username, updErr)
			}
		}
		sc.users[s.username] = u

		// 重复执行时也补齐本公司角色，不授予系统管理成员资格。
		companyAdminRole, err := tx.Role.Query().Where(roleent.OrganizationIDEQ(company.ID), roleent.CodeEQ("administrator")).Only(ctx)
		if err != nil {
			return fmt.Errorf("查询公司管理员角色: %w", err)
		}
		cm, err := tx.Membership.Query().Where(membershipent.UserID(u.ID), membershipent.OrganizationIDEQ(company.ID)).Only(ctx)
		if ent.IsNotFound(err) {
			cm, err = tx.Membership.Create().SetUserID(u.ID).SetOrganizationID(company.ID).SetEnabled(true).Save(ctx)
		}
		if err != nil {
			return fmt.Errorf("确保公司测试成员: %w", err)
		}
		assigned, err := tx.RoleAssignment.Query().Where(roleassignmentent.MembershipIDEQ(cm.ID), roleassignmentent.RoleIDEQ(companyAdminRole.ID)).Exist(ctx)
		if err != nil {
			return err
		}
		if !assigned {
			if _, err := tx.RoleAssignment.Create().SetMembershipID(cm.ID).SetRoleID(companyAdminRole.ID).Save(ctx); err != nil {
				return err
			}
		}
	}
	// 经营操作的创建人与审批人使用真实公司成员，不借用系统管理员身份。
	sc.adminUser = sc.users["zhangqiang"]
	return nil
}

// 2. 基础参考数据（港口、船司）
