package data

import (
	"context"
	"errors"
	"reflect"
	"testing"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	ordercommissionattributionent "github.com/roncin/roncin-go-admin/server/internal/data/ent/ordercommissionattribution"
	orderpersonnelent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderpersonnel"
	partnerent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partner"
)

func testPartnerCustomerStaff(userID uuid.UUID) []*biz.PartnerAssignment {
	return []*biz.PartnerAssignment{
		{Role: biz.PartnerAssignmentOperator, UserID: userID},
		{Role: biz.PartnerAssignmentSales, UserID: userID},
		{Role: biz.PartnerAssignmentCustomerService, UserID: userID},
	}
}

func TestPartnerCreateAssignmentEligibility(t *testing.T) {
	data, cleanup := getIntegrationData(t)
	defer cleanup()
	ctx := context.Background()
	client, err := data.client(ctx)
	if err != nil {
		t.Fatal(err)
	}
	company, err := client.Organization.Create().SetCode("PARTNER-COMPANY").SetName("客户测试公司").SetKind("company").SetBaseCurrency("CNY").Save(ctx)
	if err != nil {
		t.Fatal(err)
	}
	department, err := client.Organization.Create().SetCode("PARTNER-DEPARTMENT").SetName("客户测试部门").SetKind("department").SetParentID(company.ID).Save(ctx)
	if err != nil {
		t.Fatal(err)
	}
	actor, err := client.User.Create().SetDisplayName("无成员关系的初始化管理员").SetIsBootstrapAdmin(true).Save(ctx)
	if err != nil {
		t.Fatal(err)
	}
	employee, err := client.User.Create().SetDisplayName("部门业务员").Save(ctx)
	if err != nil {
		t.Fatal(err)
	}
	membership, err := client.Membership.Create().SetUserID(employee.ID).SetOrganizationID(department.ID).SetEnabled(true).Save(ctx)
	if err != nil {
		t.Fatal(err)
	}
	uc := biz.NewPartnerUsecase(NewPartnerRepo(data))

	t.Run("快捷创建记录无成员关系的创建人", func(t *testing.T) {
		created, err := uc.Create(ctx, company.ID, actor.ID, &biz.Partner{
			LegalName: "测试的", IsCasual: true,
			Roles:       []*biz.PartnerRole{{Type: biz.PartnerRoleCustomer, Enabled: true}},
			Assignments: testPartnerCustomerStaff(employee.ID),
		}, biz.PartnerSettlementRuleWriteAccess{Create: true, Update: true})
		if err != nil {
			t.Fatalf("快捷创建客户失败: %v", err)
		}
		if !created.IsCasual || len(created.Roles) != 1 || created.Roles[0].Type != biz.PartnerRoleCustomer || !created.Roles[0].Enabled {
			t.Fatalf("散客或客户角色未保存: %+v", created)
		}
		if len(created.Assignments) != 4 {
			t.Fatalf("应保存三岗与创建人: %+v", created.Assignments)
		}
		var creator *biz.PartnerAssignment
		for _, assignment := range created.Assignments {
			if assignment.Role == biz.PartnerAssignmentCreator {
				creator = assignment
			}
		}
		if creator == nil || creator.UserID != actor.ID || creator.OrganizationID != company.ID {
			t.Fatalf("创建人事实或公司归属不正确: %+v", created.Assignments)
		}
	})

	for _, tc := range []struct {
		name   string
		reject bool
		setup  func() error
		actor  bool
	}{
		{name: "无成员关系不能担任业务员", reject: true, actor: true},
		{name: "启用部门成员可担任业务员"},
		{name: "停用用户不能担任业务员", reject: true, setup: func() error { return client.User.UpdateOne(employee).SetEnabled(false).Exec(ctx) }},
		{name: "停用成员关系不能担任业务员", reject: true, setup: func() error {
			if err := client.User.UpdateOne(employee).SetEnabled(true).Exec(ctx); err != nil {
				return err
			}
			return client.Membership.UpdateOne(membership).SetEnabled(false).Exec(ctx)
		}},
		{name: "停用部门不能担任业务员", reject: true, setup: func() error {
			if err := client.Membership.UpdateOne(membership).SetEnabled(true).Exec(ctx); err != nil {
				return err
			}
			return client.Organization.UpdateOne(department).SetEnabled(false).Exec(ctx)
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if tc.setup != nil {
				if err := tc.setup(); err != nil {
					t.Fatal(err)
				}
			}
			userID := employee.ID
			if tc.actor {
				userID = actor.ID
			}
			created, err := uc.Create(ctx, company.ID, actor.ID, &biz.Partner{
				LegalName: tc.name, IsCasual: true,
				Roles: []*biz.PartnerRole{{Type: biz.PartnerRoleCustomer, Enabled: true}},
				Assignments: []*biz.PartnerAssignment{
					{Role: biz.PartnerAssignmentOperator, UserID: employee.ID},
					{Role: biz.PartnerAssignmentSales, UserID: userID},
					{Role: biz.PartnerAssignmentCustomerService, UserID: employee.ID},
				},
			}, biz.PartnerSettlementRuleWriteAccess{Create: true, Update: true})
			if tc.reject {
				if !errors.Is(err, biz.ErrPartnerInvalidArgument) {
					t.Fatalf("应拒绝无资格业务员，实际: %v", err)
				}
				exists, queryErr := client.Partner.Query().Where(partnerent.LegalNameEQ(tc.name)).Exist(ctx)
				if queryErr != nil || exists {
					t.Fatalf("拒绝后不应留下客户记录，exists=%v err=%v", exists, queryErr)
				}
				return
			}
			if err != nil {
				t.Fatalf("合法部门业务员创建失败: %v", err)
			}
			if len(created.Assignments) != 4 {
				t.Fatalf("责任人数量错误: %d", len(created.Assignments))
			}
			for _, assignment := range created.Assignments {
				if assignment.OrganizationID != company.ID {
					t.Fatalf("责任人经营归属应为公司: %+v", assignment)
				}
				if assignment.Role == biz.PartnerAssignmentSales && assignment.UserID != employee.ID {
					t.Fatalf("业务员错误: %+v", assignment)
				}
			}
		})
	}
}

func TestPartnerUpdateRequiresCustomerStaffPostgres(t *testing.T) {
	d, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	ctx := t.Context()
	f := newCreditPartnerFixture(t, d)
	d.db.Membership.Create().SetUserID(f.actorID).SetOrganizationID(f.organizationID).SetEnabled(true).SaveX(ctx)
	uc := biz.NewPartnerUsecase(NewPartnerRepo(d))
	access := biz.PartnerSettlementRuleWriteAccess{}
	create := func(t *testing.T, name string, roles []*biz.PartnerRole, assignments []*biz.PartnerAssignment) *biz.Partner {
		t.Helper()
		created, err := uc.Create(ctx, f.organizationID, f.actorID, &biz.Partner{
			LegalName: name, Roles: roles, Assignments: assignments,
			Contacts: []*biz.PartnerContact{{Name: "原联系人"}},
		}, access)
		if err != nil {
			t.Fatal(err)
		}
		return created
	}
	assertRejected := func(t *testing.T, original *biz.Partner, assignments []*biz.PartnerAssignment) {
		t.Helper()
		beforeAudits := d.db.AuditLog.Query().CountX(ctx)
		_, err := uc.Update(ctx, f.organizationID, f.actorID, original.ID, biz.PartnerUpdateInput{Partner: &biz.Partner{
			LegalName: "不得落库的新名称", Assignments: assignments,
			Contacts: []*biz.PartnerContact{{Name: "不得落库的新联系人"}},
		}}, access)
		if !errors.Is(err, biz.ErrPartnerCustomerStaffRequired) {
			t.Fatalf("更新缺岗客户应被拒绝，实际: %v", err)
		}
		stored, err := uc.Get(ctx, f.organizationID, original.ID)
		if err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(stored, original) {
			t.Fatalf("缺岗保存应保留原档案、联系人和岗位，实际: %+v", stored)
		}
		if got := d.db.AuditLog.Query().CountX(ctx); got != beforeAudits {
			t.Fatalf("失败更新写入了审计，更新前 %d，更新后 %d", beforeAudits, got)
		}
	}
	customer := []*biz.PartnerRole{{Type: biz.PartnerRoleCustomer, Enabled: true}}
	staff := testPartnerCustomerStaff(f.actorID)
	original := create(t, "三岗客户", customer, staff)
	for _, omitted := range staff {
		t.Run("清空"+string(omitted.Role), func(t *testing.T) {
			var remaining []*biz.PartnerAssignment
			for _, assignment := range staff {
				if assignment.Role != omitted.Role {
					remaining = append(remaining, assignment)
				}
			}
			assertRejected(t, original, remaining)
		})
	}
	t.Run("供应商兼客户清空岗位", func(t *testing.T) {
		roles := []*biz.PartnerRole{{Type: biz.PartnerRoleSupplier, Enabled: true}, {Type: biz.PartnerRoleCustomer, Enabled: true}}
		assertRejected(t, create(t, "供应商兼客户", roles, staff), nil)
	})
	t.Run("客户角色停用可空岗保存", func(t *testing.T) {
		roles := []*biz.PartnerRole{{Type: biz.PartnerRoleSupplier, Enabled: true}, {Type: biz.PartnerRoleCustomer}}
		created := create(t, "客户角色停用", roles, nil)
		if _, err := uc.Update(ctx, f.organizationID, f.actorID, created.ID, biz.PartnerUpdateInput{Partner: &biz.Partner{
			LegalName: "客户角色停用修改名称",
		}}, access); err != nil {
			t.Fatal(err)
		}
	})
	t.Run("纯供应商可空岗保存及切换角色", func(t *testing.T) {
		roles := []*biz.PartnerRole{{Type: biz.PartnerRoleSupplier, Enabled: true}}
		created := create(t, "纯供应商", roles, nil)
		updated, err := uc.Update(ctx, f.organizationID, f.actorID, created.ID, biz.PartnerUpdateInput{Partner: &biz.Partner{
			LegalName: "纯供应商修改名称",
		}}, access)
		if err != nil {
			t.Fatal(err)
		}
		if len(updated.Assignments) != 1 || updated.Assignments[0].Role != biz.PartnerAssignmentCreator {
			t.Fatalf("空岗供应商应只保留创建人: %+v", updated.Assignments)
		}
		updated, err = uc.UpdateRoles(ctx, f.organizationID, f.actorID, created.ID, []biz.PartnerRoleType{biz.PartnerRoleSupplier, biz.PartnerRoleCustomer})
		if err != nil {
			t.Fatalf("身份切换可以给缺岗供应商增加客户角色: %v", err)
		}
		assertRejected(t, updated, nil)
	})
	t.Run("同一人可兼任三岗并更新", func(t *testing.T) {
		other := d.db.User.Create().SetDisplayName("调整后的三岗负责人").SaveX(ctx)
		d.db.Membership.Create().SetUserID(other.ID).SetOrganizationID(f.organizationID).SetEnabled(true).SaveX(ctx)
		updated, err := uc.Update(ctx, f.organizationID, f.actorID, original.ID, biz.PartnerUpdateInput{Partner: &biz.Partner{
			LegalName: original.LegalName, Assignments: testPartnerCustomerStaff(other.ID),
		}}, access)
		if err != nil {
			t.Fatal(err)
		}
		if len(updated.Assignments) != 4 {
			t.Fatalf("应保存三岗与创建人: %+v", updated.Assignments)
		}
		for _, assignment := range updated.Assignments {
			if assignment.Role != biz.PartnerAssignmentCreator && assignment.UserID != other.ID {
				t.Fatalf("岗位 %s 未更新为同一负责人: %+v", assignment.Role, assignment)
			}
		}
	})
}

func TestPartnerMultiRoleOrderPostgres(t *testing.T) {
	data, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	ctx := context.Background()
	fixture := newOrderPostgresFixture(t, data)
	uc := biz.NewPartnerUsecase(NewPartnerRepo(data))
	partner, err := uc.Create(ctx, fixture.organizationID, fixture.actorID, &biz.Partner{
		LegalName: "兼岗快捷客户", IsCasual: true,
		Roles: []*biz.PartnerRole{{Type: biz.PartnerRoleCustomer, Enabled: true}},
		Assignments: []*biz.PartnerAssignment{
			{Role: biz.PartnerAssignmentSales, UserID: fixture.actorID},
			{Role: biz.PartnerAssignmentOperator, UserID: fixture.actorID},
			{Role: biz.PartnerAssignmentCustomerService, UserID: fixture.actorID},
		},
	}, biz.PartnerSettlementRuleWriteAccess{Create: true, Update: true})
	if err != nil {
		t.Fatalf("同一成员兼任三个岗位创建客户失败: %v", err)
	}
	if len(partner.Assignments) != 4 {
		t.Fatalf("客户应保存三个业务岗位和创建人: %+v", partner.Assignments)
	}
	input := fixture.validInput()
	input.CustomerID = partner.ID
	input.PersonnelAssignments = []*biz.OrderPersonnel{
		{Role: biz.OrderPersonnelRoleSales, UserID: fixture.actorID, OrganizationID: fixture.organizationID},
		{Role: biz.OrderPersonnelRoleOperator, UserID: fixture.actorID, OrganizationID: fixture.organizationID},
		{Role: biz.OrderPersonnelRoleCustomerService, UserID: fixture.actorID, OrganizationID: fixture.organizationID},
	}
	order, err := fixture.newUsecase().Create(ctx, fixture.organizationID, fixture.actorID, input)
	if err != nil {
		t.Fatalf("兼岗客户创建订单失败: %v", err)
	}
	client, err := data.client(ctx)
	if err != nil {
		t.Fatal(err)
	}
	snapshots, err := client.OrderCommissionAttribution.Query().Where(ordercommissionattributionent.OrderIDEQ(order.ID)).All(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(snapshots) != 3 {
		t.Fatalf("应保留三岗位提成快照，实际 %d", len(snapshots))
	}
	personnelIDs := make(map[uuid.UUID]struct{})
	personnelRows, err := client.OrderPersonnel.Query().Where(orderpersonnelent.OrderIDEQ(order.ID)).All(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for _, row := range personnelRows {
		personnelIDs[row.ID] = struct{}{}
	}
	roles := make(map[string]bool)
	for _, snapshot := range snapshots {
		if snapshot.EmployeeID != fixture.actorID || snapshot.OrganizationID != fixture.organizationID || snapshot.CustomerID != partner.ID {
			t.Fatalf("快照归属不正确: %+v", snapshot)
		}
		// source_assignment_id 语义为订单人员行 ID，快照取数源必须是订单人员。
		if _, ok := personnelIDs[snapshot.SourceAssignmentID]; !ok {
			t.Fatalf("快照来源行不在订单人员表中: %+v", snapshot)
		}
		roles[string(snapshot.PersonnelRole)] = true
	}
	for _, role := range []string{"SALES", "OPERATOR", "CUSTOMER_SERVICE"} {
		if !roles[role] {
			t.Fatalf("缺少岗位快照 %s", role)
		}
	}
}
