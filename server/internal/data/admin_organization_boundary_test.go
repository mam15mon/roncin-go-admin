package data

import (
	"context"
	"errors"
	"testing"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/numberrule"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/organization"
)

func TestAdminOrganizationSystemProjectionWithoutStoredCurrency(t *testing.T) {
	item := &ent.Organization{Kind: organization.KindSystem}
	projected, err := organizationToBizWithCurrency(item, []*ent.Organization{item})
	if err != nil || projected.BaseCurrency != "" {
		t.Fatalf("系统组织列表投影 = %+v, %v", projected, err)
	}
}

func TestAdminOrganizationSystemCannotBeDisabledPostgres(t *testing.T) {
	data, cleanup := getIntegrationData(t)
	defer cleanup()
	ctx := context.Background()
	systemID, _ := newCrossCalcOrgTree(t, data)
	repo := NewAdminRepo(data)
	audit := &biz.AuditEvent{Action: "admin.organization.update", Result: "success", Details: map[string]string{}}
	if _, err := repo.CreateOrganization(ctx, &biz.AdminOrganization{Kind: biz.OrganizationKindSystem}, audit); !errors.Is(err, biz.ErrAdminInvalidArgument) {
		t.Fatalf("组织管理仓储创建系统工作台返回 %v", err)
	}
	// 即使调用者把 kind 声明为公司，仓储也使用当前组织行判断。
	input := &biz.AdminOrganization{ID: systemID, Kind: biz.OrganizationKindCompany, Name: "系统管理新名称", BaseCurrency: "CAD"}
	if _, err := repo.UpdateOrganization(ctx, systemID, input, audit); !errors.Is(err, biz.ErrAdminOrganizationSystemDisableBlocked) {
		t.Fatalf("仓储直接停用系统工作台返回 %v", err)
	}
	before := data.db.Organization.GetX(ctx, systemID)
	if !before.Enabled || before.Name == input.Name {
		t.Fatalf("停用请求改动了系统组织: %+v", before)
	}
	input.Enabled = true
	updated, err := repo.UpdateOrganization(ctx, systemID, input, audit)
	if err != nil || updated.BaseCurrency != "" || updated.Name != input.Name {
		t.Fatalf("更新系统组织 = %+v, %v", updated, err)
	}
	detail, err := repo.GetOrganization(ctx, systemID)
	if err != nil || detail.BaseCurrency != "" {
		t.Fatalf("系统组织详情 = %+v, %v", detail, err)
	}
	items, err := repo.ListOrganizations(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for _, item := range items {
		if item.ID == systemID && item.BaseCurrency != "" {
			t.Fatalf("组织列表泄露系统币种占位值: %+v", item)
		}
	}
	stored := data.db.Organization.GetX(ctx, systemID)
	if stored.BaseCurrency == nil || *stored.BaseCurrency != "CNY" {
		t.Fatalf("系统组织占位值被覆盖: %+v", stored)
	}
}

func TestAdminOrganizationDepartmentAndTeamHaveNoNumberRules(t *testing.T) {
	data, cleanup := getIntegrationData(t)
	defer cleanup()
	ctx := context.Background()
	_, parentID := newCrossCalcOrgTree(t, data)
	usecase := biz.NewAdminUsecase(NewAdminRepo(data), data)
	for _, kind := range []biz.OrganizationKind{biz.OrganizationKindDepartment, biz.OrganizationKindTeam} {
		created, err := usecase.CreateOrganization(ctx, parentID, &biz.AdminOrganization{
			Code: string(kind), Name: string(kind), Kind: kind, ParentID: &parentID,
		})
		if err != nil || created.BaseCurrency != "CAD" {
			t.Fatalf("创建 %s = %+v, %v", kind, created, err)
		}
		if data.db.NumberRule.Query().Where(numberrule.OrganizationIDEQ(created.ID)).ExistX(ctx) {
			t.Fatalf("创建 %s 时不应生成编号规则", kind)
		}
		parentID = created.ID
	}
}
