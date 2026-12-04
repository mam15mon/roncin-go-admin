package biz

import (
	"testing"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/access"
)

func TestWorkspaceSeparatesSystemManagementAndCompanyBusiness(t *testing.T) {
	systemID, companyA, companyB := uuid.New(), uuid.New(), uuid.New()
	nodes := []OrganizationScopeNode{{ID: systemID, Kind: OrganizationKindSystem}, {ID: companyA, Kind: OrganizationKindCompany}, {ID: companyB, Kind: OrganizationKindCompany}}
	keys := []string{access.PartnerRead, access.FinanceBillRead, access.FinanceBillConfigure, access.OrderPermission(access.OrderBusinessSE, access.OrderRead), access.MasterDataPortUpdate, access.UserUpdate}
	for _, bootstrap := range []bool{false, true} {
		p := &Principal{Organization: Organization{ID: systemID, Kind: OrganizationKindSystem}, OrganizationNodes: nodes, IsBootstrapAdmin: bootstrap, RoleGrants: []RoleGrant{roleGrant("admin", DataScopeAll, keys)}}
		for _, key := range keys[:4] {
			if p.HasPermission(key) {
				t.Fatalf("system泄漏经营权限 %s", key)
			}
		}
		if !p.HasPermission(access.MasterDataPortUpdate) {
			t.Fatal("system应能维护公共港口")
		}
		p.Organization = Organization{ID: companyA, Kind: OrganizationKindCompany}
		if p.HasPermission(access.MasterDataPortUpdate) {
			t.Fatal("公司不得修改公共港口")
		}
		for _, key := range keys[:4] {
			scope, err := p.ResolvePermissionOrganizationScope(key)
			if err != nil || len(scope.ReadableOrganizationIDs) != 1 || scope.ReadableOrganizationIDs[0] != companyA || len(scope.WritableOrganizationIDs) != 1 || scope.WritableOrganizationIDs[0] != companyA {
				t.Fatalf("公司业务范围必须封闭: %s %#v %v", key, scope, err)
			}
		}
	}
}

func TestCurrencyUpdateGrantWorksInBothWorkspaces(t *testing.T) {
	for _, kind := range []OrganizationKind{OrganizationKindSystem, OrganizationKindCompany} {
		t.Run(string(kind), func(t *testing.T) {
			id := uuid.New()
			p := &Principal{
				Organization:      Organization{ID: id, Kind: kind},
				OrganizationNodes: []OrganizationScopeNode{{ID: id, Kind: kind}},
				RoleGrants:        []RoleGrant{roleGrant("finance", DataScopeOrganization, []string{access.FinanceFeeSettingUpdate})},
			}
			if p.HasPermissionInScope(access.MasterDataCurrencyUpdate, DataScopeOrganization) {
				t.Fatal("费用设置权限不能用于启停币种")
			}
			p.RoleGrants = append(p.RoleGrants, roleGrant("currency", DataScopeOrganization, []string{access.MasterDataCurrencyUpdate}))
			if !p.HasPermissionInScope(access.MasterDataCurrencyUpdate, DataScopeOrganization) {
				t.Fatal("当前工作台明确授予的币种启停权限应生效")
			}
		})
	}
}
