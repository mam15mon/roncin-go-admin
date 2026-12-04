package access

import (
	"strings"
	"testing"
)

func TestManifestPermissionKeysAreUnique(t *testing.T) {
	seen := make(map[string]struct{}, len(manifest))
	for _, permission := range Manifest() {
		if permission.Key == "" || permission.Name == "" || permission.Group == "" || permission.Description == "" {
			t.Fatalf("权限定义字段不能为空: %+v", permission)
		}
		if _, exists := seen[permission.Key]; exists {
			t.Fatalf("权限码重复: %s", permission.Key)
		}
		seen[permission.Key] = struct{}{}
	}
}

func TestManifestDoesNotContainLegacyManagePermissions(t *testing.T) {
	legacyKeys := []string{
		"system.organization.manage",
		"system.user.manage",
		"system.role.manage",
		"business.partner.manage",
		"system.master_data.read",
		"system.master_data.manage",
		"business.order.manage",
		"system.task.manage",
		"system.finance.exchange_rate.override",
	}

	keys := make(map[string]struct{}, len(manifest))
	for _, permission := range Manifest() {
		keys[permission.Key] = struct{}{}
	}
	for _, legacyKey := range legacyKeys {
		if _, exists := keys[legacyKey]; exists {
			t.Fatalf("权限清单仍包含旧权限码: %s", legacyKey)
		}
	}
}

func TestExchangeRatePermissionsBelongToCompanyWorkspace(t *testing.T) {
	for _, key := range []string{FinanceExchangeRateRead, FinanceExchangeRateCreate, FinanceExchangeRateUpdate, FinanceExchangeRateDisable} {
		if !IsCompanyBusinessPermission(key) || PermissionAllowedInWorkspace(key, true) || !PermissionAllowedInWorkspace(key, false) {
			t.Fatalf("汇率权限 %s 应只属于公司工作台", key)
		}
	}
	if !PermissionAllowedInWorkspace(FinanceFeeSettingRead, true) || !PermissionAllowedInWorkspace(FinanceFeeSettingRead, false) {
		t.Fatal("费用设置双工作台权限不得受汇率归属调整影响")
	}
}

func TestDingTalkProvisioningPermissionDependenciesAndWorkspace(t *testing.T) {
	granted := ResolveDependencies([]string{UserAuthorizeDingTalk})
	want := []string{UserAuthorizeDingTalk, UserRead, RoleRead, PermissionRead, OrganizationRead}
	if !slicesEqual(granted, want) {
		t.Fatalf("钉钉人员开通缺少组织或角色候选读取依赖: %v", granted)
	}
	for _, key := range []string{UserAuthorizeDingTalk, UserDingTalkDirectorySync} {
		if !PermissionAllowedInWorkspace(key, true) || PermissionAllowedInWorkspace(key, false) {
			t.Fatalf("钉钉同步/开通权限 %s 必须仅属于系统管理工作台", key)
		}
	}
	for _, permission := range Manifest() {
		if permission.Key == "system.user.dingtalk_invitation.manage" {
			t.Fatal("旧钉钉邀请权限不得继续授予")
		}
	}
}

func TestOrderPermissionsIncludeBusinessType(t *testing.T) {
	for _, permission := range Manifest() {
		if !strings.HasPrefix(permission.Key, "business.order.") {
			continue
		}
		if !strings.Contains(permission.Key, ".se.") && !strings.Contains(permission.Key, ".si.") && !strings.Contains(permission.Key, ".ae.") && !strings.Contains(permission.Key, ".ai.") {
			t.Fatalf("订单权限未归入已上线品类: %s", permission.Key)
		}
	}
}

func TestOrderLockPermissionIsIndependentForEveryBusinessType(t *testing.T) {
	types := []OrderBusinessType{
		OrderBusinessSE,
		OrderBusinessSI,
		OrderBusinessAE,
		OrderBusinessAI,
	}
	manifestByKey := make(map[string]Permission, len(Manifest()))
	for _, permission := range Manifest() {
		manifestByKey[permission.Key] = permission
	}

	for _, businessType := range types {
		key := OrderPermission(businessType, OrderLock)
		if key == "" {
			t.Fatalf("业务类型 %s 缺少锁定权限", businessType)
		}
		permission, ok := manifestByKey[key]
		if !ok {
			t.Fatalf("权限清单缺少 %s", key)
		}
		wantRequires := []string{
			OrderPermission(businessType, OrderRead),
			OrderPermission(businessType, OrderFeeRead),
		}
		if !slicesEqual(permission.Requires, wantRequires) {
			t.Fatalf("权限 %s 依赖 = %v，期望 %v", key, permission.Requires, wantRequires)
		}
		for _, otherType := range types {
			if otherType == businessType {
				continue
			}
			for _, required := range permission.Requires {
				if strings.Contains(required, "."+otherType.code()+".") {
					t.Fatalf("权限 %s 错误依赖其他业务类型权限 %s", key, required)
				}
			}
		}
	}
}

func TestOrderBusinessTypesReturnsDefensiveCompleteCopy(t *testing.T) {
	types := OrderBusinessTypes()
	want := []OrderBusinessType{
		OrderBusinessSE,
		OrderBusinessSI,
		OrderBusinessAE,
		OrderBusinessAI,
	}
	if len(types) != len(want) {
		t.Fatalf("订单业务类型数量 = %d，期望 %d", len(types), len(want))
	}
	for i := range want {
		if types[i] != want[i] || !types[i].Valid() {
			t.Fatalf("订单业务类型[%d] = %q，期望 %q", i, types[i], want[i])
		}
	}
	types[0] = "BROKEN"
	if OrderBusinessTypes()[0] != OrderBusinessSE {
		t.Fatal("调用方不应能修改订单业务类型真相源")
	}
	if OrderPermission("BROKEN", OrderLock) != "" {
		t.Fatal("非法业务类型不得生成锁定权限")
	}
	if !OrderBusinessLand.Valid() || !OrderBusinessRail.Valid() {
		t.Fatal("业务数据契约应保留陆运与铁路枚举")
	}
}

func TestManifestRequiresReferenceExistingKeys(t *testing.T) {
	keys := make(map[string]struct{}, len(manifest))
	for _, permission := range Manifest() {
		keys[permission.Key] = struct{}{}
	}
	for _, permission := range Manifest() {
		for _, required := range permission.Requires {
			if _, ok := keys[required]; !ok {
				t.Fatalf("权限 %s 依赖了不存在的权限码: %s", permission.Key, required)
			}
		}
	}
}

func TestManifestRequiresHaveNoCycle(t *testing.T) {
	requiresOf := make(map[string][]string, len(manifest))
	for _, permission := range Manifest() {
		requiresOf[permission.Key] = permission.Requires
	}
	var visit func(key string, path []string)
	visit = func(key string, path []string) {
		for _, ancestor := range path {
			if ancestor == key {
				t.Fatalf("权限依赖出现环: %s -> %s", strings.Join(path, " -> "), key)
			}
		}
		next := append(path[:len(path):len(path)], key)
		for _, required := range requiresOf[key] {
			visit(required, next)
		}
	}
	for _, permission := range Manifest() {
		visit(permission.Key, nil)
	}
}

func TestManifestNonReadPermissionsRequireRead(t *testing.T) {
	for _, permission := range Manifest() {
		if strings.HasSuffix(permission.Key, ".read") || permission.Key == PlatformAccess {
			continue
		}
		// 这两项专权的读取前置是公司费用台账或本品类费用，两者由写入口择一校验。
		if permission.Key == FinanceOrderFeeExchangeRateOverride || permission.Key == FinanceOrderFeeTaxRateEdit {
			if len(permission.Requires) != 0 {
				t.Fatalf("单票费用专权不应强制附加单一读取来源: %s %v", permission.Key, permission.Requires)
			}
			continue
		}
		if len(permission.Requires) == 0 {
			t.Fatalf("非读权限 %s 未声明任何依赖", permission.Key)
		}
	}
}

func TestOrderPermissionRequires(t *testing.T) {
	cases := []struct {
		operation OrderOperation
		required  []string
	}{
		{operation: OrderRead, required: nil},
		{operation: OrderCreate, required: []string{OrderPermission(OrderBusinessSE, OrderRead)}},
		{operation: OrderDelete, required: []string{OrderPermission(OrderBusinessSE, OrderRead)}},
		{operation: OrderTransition, required: []string{OrderPermission(OrderBusinessSE, OrderRead)}},
		{operation: OrderCargoItemCreate, required: []string{OrderPermission(OrderBusinessSE, OrderCargoItemRead), OrderPermission(OrderBusinessSE, OrderRead)}},
		{operation: OrderFeeDelete, required: []string{OrderPermission(OrderBusinessSE, OrderFeeRead), OrderPermission(OrderBusinessSE, OrderRead)}},
	}
	for _, item := range cases {
		if got := orderPermissionRequires(OrderBusinessSE, item.operation); !slicesEqual(got, item.required) {
			t.Fatalf("orderPermissionRequires(SE, %s) = %v, want %v", item.operation, got, item.required)
		}
	}
}

func TestOrderDeletePermissionRequiresSameBusinessRead(t *testing.T) {
	for _, businessType := range []OrderBusinessType{OrderBusinessSE, OrderBusinessSI, OrderBusinessAE, OrderBusinessAI} {
		key := "business.order." + strings.ToLower(string(businessType)) + ".delete"
		definition, exists := manifestByKey[key]
		if !exists || !strings.HasSuffix(definition.Name, "删除草稿订单") ||
			!slicesEqual(definition.Requires, []string{OrderPermission(businessType, OrderRead)}) {
			t.Errorf("草稿删除权限定义有误: %s = %+v", key, definition)
		}
	}
}

func TestSeaTransportUpdateUsesExistingBusinessPermissions(t *testing.T) {
	if !OrderTransportUpdate.Valid() {
		t.Fatal("共享航程路由动作必须可用于Proto注解")
	}
	for _, businessType := range OrderBusinessTypes() {
		expected := ""
		switch businessType {
		case OrderBusinessSE:
			expected = OrderPermission(businessType, OrderReassign)
		case OrderBusinessSI:
			expected = OrderPermission(businessType, OrderUpdate)
		}
		if actual := OrderPermission(businessType, OrderTransportUpdate); actual != expected {
			t.Fatalf("%s航程权限=%s 期望=%s", businessType, actual, expected)
		}
	}
	if OrderPermission(OrderBusinessSI, OrderReassign) != "" {
		t.Fatal("共享航程支持不能开放SI整票改配")
	}
	for _, permission := range Manifest() {
		if strings.HasSuffix(permission.Key, ".transport.update") {
			t.Fatal("共享航程动作应复用既有权限码")
		}
	}
}

func slicesEqual(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for index := range a {
		if a[index] != b[index] {
			return false
		}
	}
	return true
}

func TestResolveDependenciesExpandsTransitiveRequires(t *testing.T) {
	granted := ResolveDependencies([]string{OrderPermission(OrderBusinessSE, OrderCargoItemCreate), PartnerUpdate, RoleUpdate})
	expected := []string{
		OrderPermission(OrderBusinessSE, OrderCargoItemCreate),
		OrderPermission(OrderBusinessSE, OrderCargoItemRead),
		OrderPermission(OrderBusinessSE, OrderRead),
		PartnerUpdate,
		PartnerRead,
		RoleUpdate,
		RoleRead,
		PermissionRead,
		OrganizationRead,
	}
	if !slicesEqual(granted, expected) {
		t.Fatalf("ResolveDependencies() = %v, want %v", granted, expected)
	}
}

func TestResolveDependenciesKeepsUnknownKeysAndIsIdempotent(t *testing.T) {
	source := []string{PartnerCreate, "custom.unknown", PartnerRead, PartnerCreate}
	resolved := ResolveDependencies(source)
	if !slicesEqual(resolved, []string{PartnerCreate, PartnerRead, "custom.unknown"}) {
		t.Fatalf("ResolveDependencies() = %v", resolved)
	}
	if again := ResolveDependencies(resolved); !slicesEqual(again, resolved) {
		t.Fatalf("ResolveDependencies 不幂等: %v", again)
	}
}

func TestNotificationPermissionsBelongToSystemWorkspace(t *testing.T) {
	for _, key := range []string{NotificationPreview, NotificationTestSend} {
		if !IsSystemManagementPermission(key) || !PermissionAllowedInWorkspace(key, true) || PermissionAllowedInWorkspace(key, false) {
			t.Fatalf("通知权限%s没有限制在系统工作台", key)
		}
	}
	if !PermissionAllowedInWorkspace(UserRead, false) || !PermissionAllowedInWorkspace(UserRead, true) {
		t.Fatal("相邻用户管理权限受到影响")
	}
}

func TestCurrencyUpdatePermissionBelongsToBothWorkspaces(t *testing.T) {
	if IsSystemManagementPermission(MasterDataCurrencyUpdate) || IsCompanyBusinessPermission(MasterDataCurrencyUpdate) ||
		!PermissionAllowedInWorkspace(MasterDataCurrencyUpdate, true) || !PermissionAllowedInWorkspace(MasterDataCurrencyUpdate, false) {
		t.Fatal("币种启停权限应能在系统和公司工作台分别授予")
	}
	if !IsSystemManagementPermission(MasterDataPortUpdate) || PermissionAllowedInWorkspace(MasterDataPortUpdate, false) {
		t.Fatal("全球港口仍应由系统工作台维护")
	}
}
