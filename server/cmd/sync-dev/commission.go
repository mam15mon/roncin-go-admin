package main

import (
	"context"
	"fmt"
	financecommissionapplicationent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecommissionapplication"
	financecommissionapplicationlineent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecommissionapplicationline"
	financecommissionmanualadjustmentent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecommissionmanualadjustment"
	financecommissionruleent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecommissionrule"
	financecommissionruleassignmentent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecommissionruleassignment"
	ordercommissionattributionent "github.com/roncin/roncin-go-admin/server/internal/data/ent/ordercommissionattribution"
	orderpersonnelent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderpersonnel"
	"time"
)

func seedCommissionRules(ctx context.Context, sc *seedContext) error {
	tx := sc.tx
	co := sc.company

	rule1Name := "海运出口业务员毛利提成方案 (标准10%)"
	r1, _ := tx.FinanceCommissionRule.Query().Where(
		financecommissionruleent.OrganizationIDEQ(co.ID),
		financecommissionruleent.NameEQ(rule1Name),
	).First(ctx)
	if r1 == nil {
		created, err := tx.FinanceCommissionRule.Create().
			SetOrganizationID(co.ID).
			SetName(rule1Name).
			SetPersonnelRole(financecommissionruleent.PersonnelRoleSALES).
			SetCalculationBasis(financecommissionruleent.CalculationBasisREALIZED_PROFIT).
			SetRatePercent("10.0000").
			SetEffectiveFrom("2026-01-01").
			SetEnabled(true).
			Save(ctx)
		if err != nil {
			return fmt.Errorf("创建提成方案 %s: %w", rule1Name, err)
		}
		r1 = created
	}

	rule2Name := "海运出口操作员单票提成方案 (3%)"
	r2, _ := tx.FinanceCommissionRule.Query().Where(
		financecommissionruleent.OrganizationIDEQ(co.ID),
		financecommissionruleent.NameEQ(rule2Name),
	).First(ctx)
	if r2 == nil {
		created, err := tx.FinanceCommissionRule.Create().
			SetOrganizationID(co.ID).
			SetName(rule2Name).
			SetPersonnelRole(financecommissionruleent.PersonnelRoleOPERATOR).
			SetCalculationBasis(financecommissionruleent.CalculationBasisREALIZED_PROFIT).
			SetRatePercent("3.0000").
			SetEffectiveFrom("2026-01-01").
			SetEnabled(true).
			Save(ctx)
		if err != nil {
			return fmt.Errorf("创建提成方案 %s: %w", rule2Name, err)
		}
		r2 = created
	}

	// 分配给销售员工张强、王丽
	salesList := []string{"zhangqiang", "wangli"}
	for _, username := range salesList {
		u := sc.users[username]
		if u == nil {
			continue
		}
		aExists, _ := tx.FinanceCommissionRuleAssignment.Query().Where(
			financecommissionruleassignmentent.OrganizationIDEQ(co.ID),
			financecommissionruleassignmentent.RuleIDEQ(r1.ID),
			financecommissionruleassignmentent.EmployeeIDEQ(u.ID),
		).Exist(ctx)
		if !aExists {
			_, _ = tx.FinanceCommissionRuleAssignment.Create().
				SetOrganizationID(co.ID).
				SetRuleID(r1.ID).
				SetEmployeeID(u.ID).
				SetEffectiveFrom("2026-01-01").
				SetCreatedBy(sc.adminUser.ID).
				Save(ctx)
		}
	}

	// 分配给操作李明
	opUser := sc.users["liming"]
	if opUser != nil && r2 != nil {
		aExists, _ := tx.FinanceCommissionRuleAssignment.Query().Where(
			financecommissionruleassignmentent.OrganizationIDEQ(co.ID),
			financecommissionruleassignmentent.RuleIDEQ(r2.ID),
			financecommissionruleassignmentent.EmployeeIDEQ(opUser.ID),
		).Exist(ctx)
		if !aExists {
			_, _ = tx.FinanceCommissionRuleAssignment.Create().
				SetOrganizationID(co.ID).
				SetRuleID(r2.ID).
				SetEmployeeID(opUser.ID).
				SetEffectiveFrom("2026-01-01").
				SetCreatedBy(sc.adminUser.ID).
				Save(ctx)
		}
	}

	return nil
}

// 9. 提成经营归属、台账与月度申请
func seedCommissionLedger(ctx context.Context, sc *seedContext) error {
	tx := sc.tx
	co := sc.company
	if sc.adminUser == nil {
		return fmt.Errorf("缺少管理员用户，无法注入提成数据")
	}

	// 经营归属：全部种子订单补销售归属；SE26090002 另补操作与单证客服归属
	for _, orderNo := range sortedOrderNos(sc.orders) {
		ord := sc.orders[orderNo]
		roles := []orderpersonnelent.Role{orderpersonnelent.RoleSALES}
		if orderNo == "SE26090002" {
			roles = append(roles, orderpersonnelent.RoleOPERATOR, orderpersonnelent.RoleDOCUMENT)
		}
		for _, role := range roles {
			personnel, pErr := tx.OrderPersonnel.Query().Where(
				orderpersonnelent.OrderIDEQ(ord.ID),
				orderpersonnelent.RoleEQ(role),
			).First(ctx)
			if pErr != nil {
				continue
			}
			user, uErr := tx.User.Get(ctx, personnel.UserID)
			if uErr != nil {
				continue
			}
			attributionRole := ordercommissionattributionent.PersonnelRoleSALES
			switch role {
			case orderpersonnelent.RoleOPERATOR:
				attributionRole = ordercommissionattributionent.PersonnelRoleOPERATOR
			case orderpersonnelent.RoleDOCUMENT:
				attributionRole = ordercommissionattributionent.PersonnelRoleCUSTOMER_SERVICE
			}
			aExists, _ := tx.OrderCommissionAttribution.Query().Where(
				ordercommissionattributionent.OrderIDEQ(ord.ID),
				ordercommissionattributionent.PersonnelRoleEQ(attributionRole),
				ordercommissionattributionent.EmployeeIDEQ(user.ID),
			).Exist(ctx)
			if !aExists {
				if _, err := tx.OrderCommissionAttribution.Create().
					SetOrganizationID(co.ID).
					SetOrderID(ord.ID).
					SetCustomerID(ord.CustomerID).
					SetSourceAssignmentID(personnel.ID).
					SetEmployeeID(user.ID).
					SetEmployeeName(user.DisplayName).
					SetPersonnelRole(attributionRole).
					SetAttributedAt(personnel.CreatedAt).
					Save(ctx); err != nil {
					return fmt.Errorf("创建订单经营归属 %s/%s: %w", orderNo, attributionRole, err)
				}
			}
		}
	}

	// 月度申请独立于核销/对冲，演示涵盖待审、批准、发放与未纳入奖惩。
	employee := sc.users["wangli"]
	if employee == nil {
		return nil
	}
	for i, status := range []financecommissionapplicationent.Status{
		financecommissionapplicationent.StatusPENDING_REVIEW,
		financecommissionapplicationent.StatusAPPROVED,
		financecommissionapplicationent.StatusPAID,
	} {
		month := fmt.Sprintf("2026-%02d", 9+i)
		exists, err := tx.FinanceCommissionApplication.Query().Where(
			financecommissionapplicationent.OrganizationIDEQ(co.ID),
			financecommissionapplicationent.EmployeeIDEQ(employee.ID),
			financecommissionapplicationent.ApplicationMonthEQ(month),
		).Exist(ctx)
		if err != nil {
			return err
		}
		if exists {
			continue
		}
		now := time.Now().UTC()
		created, err := tx.FinanceCommissionApplication.Create().
			SetOrganizationID(co.ID).SetEmployeeID(employee.ID).
			SetApplicationMonth(month).SetCoverageTo(time.Date(2026, time.Month(9+i), 1, 0, 0, 0, 0, time.UTC).AddDate(0, 0, -1).Format("2006-01-02")).
			SetStatus(status).SetBaseCurrency("CNY").SetLineCount(1).
			SetTotalCommissionAmount("100").SetTotalCnyCommissionAmount("100").
			SetSubmittedAt(now).SetSubmittedBy(employee.ID).Save(ctx)
		if err != nil {
			return err
		}
		if status != financecommissionapplicationent.StatusPENDING_REVIEW {
			update := tx.FinanceCommissionApplication.UpdateOneID(created.ID).SetDecidedAt(now).SetDecidedBy(sc.adminUser.ID)
			if status == financecommissionapplicationent.StatusPAID {
				update.SetPaidAt(now).SetPaidBy(sc.adminUser.ID)
			}
			if err := update.Exec(ctx); err != nil {
				return err
			}
		}
		ord := sc.orders["SE26090001"]
		if ord == nil {
			continue
		}
		_, err = tx.FinanceCommissionApplicationLine.Create().
			SetApplicationID(created.ID).SetOrganizationID(co.ID).SetEmployeeID(employee.ID).
			SetLineType(financecommissionapplicationlineent.LineTypeORDER).
			SetOrderID(ord.ID).SetOrderNo(ord.OrderNo).SetPersonnelRole("SALES").
			SetBaseCurrency("CNY").SetCommissionAmount("100").SetCnyCommissionAmount("100").
			SetCnyExchangeRate("1").SetCumulativeAmount(fmt.Sprint((i + 1) * 100)).
			SetPreviouslyAppliedAmount(fmt.Sprint(i * 100)).Save(ctx)
		if err != nil {
			return err
		}
	}
	exists, err := tx.FinanceCommissionManualAdjustment.Query().Where(
		financecommissionmanualadjustmentent.OrganizationIDEQ(co.ID),
		financecommissionmanualadjustmentent.ReasonEQ("演示月度业务奖励"),
	).Exist(ctx)
	if err != nil {
		return err
	}
	if !exists {
		_, err = tx.FinanceCommissionManualAdjustment.Create().SetOrganizationID(co.ID).
			SetEmployeeID(employee.ID).SetCreatedBy(sc.adminUser.ID).SetDirection(financecommissionmanualadjustmentent.DirectionINCREASE).
			SetIdempotencyKey("DEV-MONTHLY-REWARD").SetAmount("50").SetBaseCurrency("CNY").SetReason("演示月度业务奖励").Save(ctx)
	}
	return err
}
