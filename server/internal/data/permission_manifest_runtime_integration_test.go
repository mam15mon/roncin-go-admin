package data

import (
	"net/http"
	"slices"
	"testing"

	adminv1 "github.com/roncin/roncin-go-admin/server/api/admin/v1"
	authv1 "github.com/roncin/roncin-go-admin/server/api/auth/v1"
	"github.com/roncin/roncin-go-admin/server/internal/access"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/permission"
)

func TestRetiredOrderPermissionsPostgres(t *testing.T) {
	f := newFeeSupplementFixture(t)
	srv := waveOneHTTP(t, f)
	client := f.data.db
	land := client.Permission.Create().SetKey("business.order.land.read").
		SetName("陆运查看订单").SetGroup("订单管理 · 陆运 · 订单").SaveX(f.ctx)
	rail := client.Permission.Create().SetKey("business.order.rail.read").
		SetName("铁路查看订单").SetGroup("订单管理 · 铁路 · 订单").SaveX(f.ctx)
	orderRead := access.OrderPermission(access.OrderBusinessSE, access.OrderRead)
	adminToken, adminUser, adminRole := waveOneActor(t, f, f.organizationID, "administrator",
		access.PermissionRead, access.RoleRead, access.RoleUpdate, orderRead, land.Key, rail.Key)
	operatorToken, _, operatorRole := waveOneActor(t, f, f.organizationID, "operator", orderRead, land.Key, rail.Key)

	catalog := &adminv1.ListPermissionsResponse{}
	waveOneRequest(t, srv, adminToken, http.MethodGet, "/api/v1/admin/permissions", nil, http.StatusOK, catalog)
	if len(catalog.Data) != len(access.Manifest()) {
		t.Fatalf("权限字典条数 = %d，期望 %d", len(catalog.Data), len(access.Manifest()))
	}
	for _, item := range catalog.Data {
		if !access.IsManifestPermission(item.GetKey()) {
			t.Fatalf("权限字典返回清单外权限 %s", item.GetKey())
		}
	}

	for name, token := range map[string]string{"公司管理员": adminToken, "普通成员": operatorToken} {
		t.Run(name, func(t *testing.T) {
			me := &authv1.MeResponse{}
			waveOneRequest(t, srv, token, http.MethodGet, "/api/v1/auth/me", nil, http.StatusOK, me)
			assertCurrentPermissions(t, me.GetData().GetPermissions(), orderRead)
			var capabilityKeys []string
			for _, capability := range me.GetData().GetPermissionCapabilities() {
				capabilityKeys = append(capabilityKeys, capability.GetKey())
			}
			assertCurrentPermissions(t, capabilityKeys, orderRead)
		})
	}

	roles := &adminv1.ListRolesResponse{}
	waveOneRequest(t, srv, adminToken, http.MethodGet, "/api/v1/admin/roles", nil, http.StatusOK, roles)
	for _, id := range []string{adminRole.ID.String(), operatorRole.ID.String()} {
		index := slices.IndexFunc(roles.Data, func(item *adminv1.AdminRole) bool { return item.GetId() == id })
		if index < 0 {
			t.Fatalf("角色列表缺少 %s", id)
		}
		assertCurrentPermissions(t, roles.Data[index].GetPermissionKeys(), orderRead)
	}
	repo := NewAdminRepo(f.data)
	current, err := repo.GetRole(f.ctx, f.organizationID, operatorRole.ID)
	if err != nil {
		t.Fatal(err)
	}
	assertCurrentPermissions(t, current.PermissionKeys, orderRead)
	profiles, err := repo.GetActorRolesPrivilegeProfiles(f.ctx, f.organizationID, adminUser.ID)
	if err != nil || len(profiles) != 1 {
		t.Fatalf("读取公司管理员提权画像: %v, %v", profiles, err)
	}
	assertCurrentPermissions(t, profiles[0].PermissionKeys, orderRead)

	path := "/api/v1/admin/roles/" + operatorRole.ID.String()
	input := &adminv1.UpdateRoleRequest{Id: operatorRole.ID.String(), Name: "编辑后的角色", Enabled: true,
		PermissionKeys: []string{orderRead, land.Key}}
	waveOneRequest(t, srv, adminToken, http.MethodPut, path, input, http.StatusBadRequest, nil)
	input.PermissionKeys = current.PermissionKeys
	updated := &adminv1.UpdateRoleResponse{}
	waveOneRequest(t, srv, adminToken, http.MethodPut, path, input, http.StatusOK, updated)
	if updated.GetData().GetName() != input.Name || !slices.Equal(updated.GetData().GetPermissionKeys(), []string{orderRead}) {
		t.Fatalf("角色保存结果不符: %v", updated.GetData())
	}
	retired := permission.KeyIn(land.Key, rail.Key)
	if count := operatorRole.QueryPermissions().Where(retired).CountX(f.ctx); count != 0 {
		t.Fatalf("普通角色保存后仍有 %d 个退役权限关联", count)
	}
	if count := adminRole.QueryPermissions().Where(retired).CountX(f.ctx); count != 2 {
		t.Fatalf("迁移前管理员应仍有 2 个退役权限关联，实际 %d", count)
	}

	// 将旧关联补回普通角色，验证迁移可同时清理两类角色的外键关联。
	operatorRole.Update().AddPermissions(land, rail).SaveX(f.ctx)
	first, err := SyncPermissionManifest(f.ctx, f.data.sqlDB)
	if err != nil || first.Removed != 2 {
		t.Fatalf("清理数据库中的退役权限: %+v, %v", first, err)
	}
	if count := client.Permission.Query().Where(retired).CountX(f.ctx); count != 0 {
		t.Fatalf("同步后目录仍有 %d 个退役权限", count)
	}
	var remaining int
	if err := f.data.sqlDB.QueryRowContext(f.ctx, "SELECT count(*) FROM role_permissions WHERE permission_id IN ($1, $2)",
		land.ID, rail.ID).Scan(&remaining); err != nil || remaining != 0 {
		t.Fatalf("同步后仍有退役权限关联: %d, %v", remaining, err)
	}
	second, err := SyncPermissionManifest(f.ctx, f.data.sqlDB)
	if err != nil || *second != (PermissionManifestSyncSummary{}) {
		t.Fatalf("重复同步应没有变更: %+v, %v", second, err)
	}
}

func assertCurrentPermissions(t *testing.T, keys []string, required string) {
	t.Helper()
	for _, key := range keys {
		if !access.IsManifestPermission(key) {
			t.Errorf("返回了清单外权限 %s", key)
		}
	}
	if !slices.Contains(keys, required) {
		t.Errorf("有效权限 %s 丢失: %v", required, keys)
	}
}
