package biz

import (
	"testing"

	"github.com/google/uuid"
)

func TestAdminOrganizationUpdateIgnoresCurrencyOutsideCompany(t *testing.T) {
	for _, kind := range []OrganizationKind{OrganizationKindSystem, OrganizationKindDepartment, OrganizationKindTeam} {
		t.Run(string(kind), func(t *testing.T) {
			id := uuid.New()
			repo := &adminRepoStub{organization: &AdminOrganization{ID: id, Kind: kind, BaseCurrency: "CNY"}}
			updated, err := NewAdminUsecase(repo, nil).UpdateOrganization(t.Context(), uuid.New(), id, id, "更新名称", true, "非币种输入", "")
			if err != nil || updated.BaseCurrency != "" || updated.Name != "更新名称" {
				t.Fatalf("更新组织 = %+v, %v", updated, err)
			}
		})
	}
}

func TestAdminOrganizationCannotDisableSystemWorkspace(t *testing.T) {
	id := uuid.New()
	repo := &adminRepoStub{organization: &AdminOrganization{ID: id, Kind: OrganizationKindSystem}}
	_, err := NewAdminUsecase(repo, nil).UpdateOrganization(t.Context(), uuid.New(), id, id, "系统管理", false, "", "")
	if err != ErrAdminOrganizationSystemDisableBlocked || repo.auditEvent != nil {
		t.Fatalf("停用系统工作台返回 %v，仓储写入 = %v", err, repo.auditEvent != nil)
	}
}
