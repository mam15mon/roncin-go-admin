package data

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"github.com/google/uuid"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/auditlog"
	currencyent "github.com/roncin/roncin-go-admin/server/internal/data/ent/currency"
	organizationent "github.com/roncin/roncin-go-admin/server/internal/data/ent/organization"
	"github.com/roncin/roncin-go-admin/server/internal/security/password"
)

func TestReferenceDataOrganizationCurrencyEnablement(t *testing.T) {
	data, cleanup := getIntegrationData(t)
	defer cleanup()

	ctx := context.Background()
	hqID, branchID := newCrossCalcOrgTree(t, data)
	repo := NewReferenceDataRepo(data)

	// 1. 分公司默认读取货币列表：本位币锁定，主流币种默认启用
	currencies, err := repo.ListCurrencies(ctx, branchID, false)
	if err != nil {
		t.Fatalf("ListCurrencies(branchID, false) error = %v", err)
	}
	if len(currencies) == 0 {
		t.Fatalf("currencies is empty")
	}

	// 本位币 CAD 必须排在第一位且 IsBaseCurrency=true, Enabled=true
	first := currencies[0]
	if first.Code != "CAD" || !first.IsBaseCurrency || !first.Enabled {
		t.Fatalf("first currency = %#v, want CAD with IsBaseCurrency=true and Enabled=true", first)
	}

	// 2. 分公司仅拉取已启用币种 (enabledOnly=true)
	enabledCurrencies, err := repo.ListCurrencies(ctx, branchID, true)
	if err != nil {
		t.Fatalf("ListCurrencies(branchID, true) error = %v", err)
	}
	enabledCodeMap := make(map[string]bool)
	for _, c := range enabledCurrencies {
		if !c.Enabled {
			t.Fatalf("currency %s should be enabled", c.Code)
		}
		enabledCodeMap[c.Code] = true
	}

	// 验证 9 个核心币种及本位币默认必须全部激活
	expectedDefaults := []string{"USD", "GBP", "EUR", "CHF", "AUD", "SGD", "HKD", "THB", "CNY", "CAD"}
	for _, expected := range expectedDefaults {
		if !enabledCodeMap[expected] {
			t.Fatalf("expected default currency %s to be enabled, but it was not", expected)
		}
	}

	// 验证未在默认列表中的币种（如 JPY）默认未激活
	if enabledCodeMap["JPY"] {
		t.Fatalf("JPY should not be enabled by default for branch")
	}

	// 3. 尝试禁用本位币必须被拦截报错
	if _, err := repo.SetCurrencyEnabled(ctx, branchID, "CAD", false); err != biz.ErrCurrencyBaseCannotBeDisabled {
		t.Fatalf("SetCurrencyEnabled(CAD, false) error = %v, want ErrCurrencyBaseCannotBeDisabled", err)
	}

	// 4. 分公司停用与重新启用非本位币 (如 USD)
	updated, err := repo.SetCurrencyEnabled(ctx, branchID, "USD", false)
	if err != nil {
		t.Fatalf("SetCurrencyEnabled(USD, false) error = %v", err)
	}
	if updated.Enabled {
		t.Fatalf("updated USD enabled = true, want false")
	}

	// 再次拉取 enabledOnly 应该不再包含 USD
	afterDisable, err := repo.ListCurrencies(ctx, branchID, true)
	if err != nil {
		t.Fatalf("ListCurrencies(branchID, true) error = %v", err)
	}
	for _, c := range afterDisable {
		if c.Code == "USD" {
			t.Fatalf("disabled USD should not be in enabledOnly list")
		}
	}

	// 重新启用 USD
	reEnabled, err := repo.SetCurrencyEnabled(ctx, branchID, "USD", true)
	if err != nil {
		t.Fatalf("SetCurrencyEnabled(USD, true) error = %v", err)
	}
	if !reEnabled.Enabled {
		t.Fatalf("reEnabled USD enabled = false, want true")
	}

	// 分公司停用及启用币种始终只修改本公司的配置。
	hqCurrencies, err := repo.ListCurrencies(ctx, hqID, false)
	if err != nil {
		t.Fatalf("ListCurrencies(hqID, false) error = %v", err)
	}
	for _, c := range hqCurrencies {
		if c.Code == "USD" && !c.Enabled {
			t.Fatal("公司启停不应修改全局 USD 状态")
		}
	}
}

func TestAdminOrganizationCreateInitializesEnabledCurrencies(t *testing.T) {
	data, cleanup := getIntegrationData(t)
	defer cleanup()

	ctx := context.Background()
	adminRepo := NewAdminRepo(data)
	refRepo := NewReferenceDataRepo(data)
	hqID, _ := newCrossCalcOrgTree(t, data)
	systemOrganization, err := data.db.Organization.Get(ctx, hqID)
	if err != nil {
		t.Fatal(err)
	}
	systemCode := systemOrganization.Code
	if err := data.WithTx(ctx, func(tx *ent.Tx) error {
		_, err := BootstrapAdministrator(ctx, tx, BootstrapAdministratorInput{Username: "initial.admin", DisplayName: "初始管理员", PlainPassword: "test-password-123456", HashPassword: password.Hash, OrganizationCode: systemCode, OrganizationName: "系统管理"})
		return err
	}); err != nil {
		t.Fatal(err)
	}

	newCompany, err := adminRepo.CreateOrganization(ctx, &biz.AdminOrganization{
		Code:         "NEW-BRANCH-01",
		Name:         "新设立分公司",
		Kind:         biz.OrganizationKindCompany,
		BaseCurrency: "USD",
	}, &biz.AuditEvent{Action: "admin.organization.create", Result: "success", Details: map[string]string{}})
	if err != nil {
		t.Fatalf("CreateOrganization error = %v", err)
	}

	// 检查数据库中持久化的 enabled_currencies
	orgEntity, err := data.db.Organization.Get(ctx, newCompany.ID)
	if err != nil {
		t.Fatalf("Get organization error = %v", err)
	}
	if len(orgEntity.EnabledCurrencies) == 0 {
		t.Fatalf("expected organization to have persisted enabled_currencies")
	}

	// 检查通过 ListCurrencies 读取的已激活币种
	enabledList, err := refRepo.ListCurrencies(ctx, newCompany.ID, true)
	if err != nil {
		t.Fatalf("ListCurrencies error = %v", err)
	}
	enabledMap := make(map[string]bool)
	for _, item := range enabledList {
		enabledMap[item.Code] = true
	}

	wantCodes := []string{"USD", "GBP", "EUR", "CHF", "AUD", "SGD", "HKD", "THB", "CNY"}
	for _, code := range wantCodes {
		if !enabledMap[code] {
			t.Fatalf("expected currency %s to be enabled on new company", code)
		}
	}
	if enabledMap["JPY"] {
		t.Fatalf("JPY should not be enabled by default on new company")
	}

	// 2. 测试创建本币为非 9 大预设币种（例如 CAD）的公司：本币 CAD 必须一并激活
	cadCompany, err := adminRepo.CreateOrganization(ctx, &biz.AdminOrganization{
		Code:         "NEW-BRANCH-CAD",
		Name:         "新设立加拿大分公司",
		Kind:         biz.OrganizationKindCompany,
		BaseCurrency: "CAD",
	}, &biz.AuditEvent{Action: "admin.organization.create", Result: "success", Details: map[string]string{}})
	if err != nil {
		t.Fatalf("CreateOrganization with CAD error = %v", err)
	}

	cadOrg, err := data.db.Organization.Get(ctx, cadCompany.ID)
	if err != nil {
		t.Fatalf("Get cad organization error = %v", err)
	}
	hasCAD := false
	for _, c := range cadOrg.EnabledCurrencies {
		if c == "CAD" {
			hasCAD = true
			break
		}
	}
	if !hasCAD {
		t.Fatalf("expected CAD to be in enabled_currencies for CAD company")
	}

	// 仓储直调同样不能改写公司本位币。
	_, err = adminRepo.UpdateOrganization(ctx, hqID, &biz.AdminOrganization{
		ID:           newCompany.ID,
		Name:         "新设立分公司-已更名",
		Kind:         biz.OrganizationKindCompany,
		Enabled:      true,
		BaseCurrency: "CAD",
	}, &biz.AuditEvent{Action: "admin.organization.update", Result: "success", Details: map[string]string{}})
	if !errors.Is(err, biz.ErrAdminOrganizationBaseCurrencyImmutable) {
		t.Fatalf("变更公司本位币返回 %v，期望 %v", err, biz.ErrAdminOrganizationBaseCurrencyImmutable)
	}
	reloaded := data.db.Organization.GetX(ctx, newCompany.ID)
	if reloaded.BaseCurrency == nil || *reloaded.BaseCurrency != "USD" || reloaded.Name != newCompany.Name {
		t.Fatalf("拒绝修改后仍应保持原值: %+v", reloaded)
	}
}

func TestReferenceDataSystemCurrencyCatalog(t *testing.T) {
	data, cleanup := getIntegrationData(t)
	defer cleanup()
	ctx := context.Background()
	hqID, branchID := newCrossCalcOrgTree(t, data)
	repo := NewReferenceDataRepo(data)
	actorID := uuid.New()
	ctx = biz.WithPrincipal(ctx, &biz.Principal{UserID: actorID})
	if _, err := repo.SetCurrencyEnabled(ctx, hqID, "CAD", false); !errors.Is(err, biz.ErrCurrencyBaseInUse) {
		t.Fatalf("停用启用公司本位币返回 %v", err)
	}
	// 系统列中的 CNY 占位值不限制全局停用，停用公司的本位币亦不限制。
	inactive := data.db.Organization.Create().SetCode("INACTIVE").SetName("停用公司").
		SetKind(organizationent.KindCompany).SetBaseCurrency("CNY").SetEnabled(false).SaveX(ctx)
	disabled, err := repo.SetCurrencyEnabled(ctx, hqID, "CNY", false)
	if err != nil || disabled.Enabled || disabled.IsBaseCurrency {
		t.Fatalf("总部停用全局 CNY = %+v, %v", disabled, err)
	}
	if _, err := repo.SetCurrencyEnabled(ctx, branchID, "CNY", true); !errors.Is(err, biz.ErrCurrencyGloballyDisabled) {
		t.Fatalf("公司启用全局停用币种返回 %v", err)
	}
	adminRepo := NewAdminRepo(data)
	_, err = adminRepo.UpdateOrganization(ctx, hqID, &biz.AdminOrganization{
		ID: inactive.ID, Name: inactive.Name, Enabled: true, BaseCurrency: "CNY",
	}, &biz.AuditEvent{Action: "admin.organization.update", Result: "success", Details: map[string]string{}})
	if !errors.Is(err, biz.ErrAdminOrganizationCurrency) {
		t.Fatalf("公司本位币全局停用时重新启用公司返回 %v", err)
	}

	for _, test := range []struct {
		orgID       uuid.UUID
		enabledOnly bool
		wantCNY     bool
	}{
		{hqID, false, true}, {hqID, true, false},
		{uuid.Nil, false, true}, {uuid.Nil, true, false},
		{branchID, false, false}, {branchID, true, false},
	} {
		items, err := repo.ListCurrencies(ctx, test.orgID, test.enabledOnly)
		if err != nil || len(items) == 0 {
			t.Fatalf("组织 %s 读取币种失败: %v", test.orgID, err)
		}
		foundCNY := false
		for i, item := range items {
			wantBase := test.orgID == branchID && i == 0
			if item.IsBaseCurrency != wantBase || (wantBase && (item.Code != "CAD" || !item.Enabled)) {
				t.Fatalf("组织 %s 的本位币投影错误: %+v", test.orgID, item)
			}
			if item.Code == "CNY" {
				foundCNY = true
				if item.Enabled {
					t.Fatal("总部应返回 CNY 的真实停用状态")
				}
			}
		}
		if foundCNY != test.wantCNY {
			t.Fatalf("组织 %s 的列表包含 CNY = %v，enabledOnly = %v", test.orgID, foundCNY, test.enabledOnly)
		}
	}
	enabled, err := repo.SetCurrencyEnabled(ctx, hqID, "CNY", true)
	if err != nil || !enabled.Enabled || enabled.IsBaseCurrency || !data.db.Currency.GetX(ctx, enabled.ID).Enabled {
		t.Fatalf("总部重新启用全局 CNY = %+v, %v", enabled, err)
	}
	if _, err := repo.SetCurrencyEnabled(ctx, branchID, "CNY", false); err != nil {
		t.Fatal(err)
	}

	logs := data.db.AuditLog.Query().Where(auditlog.ActionEQ("master_data.currency.set_enabled")).AllX(ctx)
	if len(logs) != 3 {
		t.Fatalf("三个成功操作应各写一条审计记录，实际 %d", len(logs))
	}
	got := map[[2]string]bool{}
	for _, entry := range logs {
		var details map[string]string
		if err := json.Unmarshal(entry.Details, &details); err != nil {
			t.Fatal(err)
		}
		if entry.UserID == nil || *entry.UserID != actorID || entry.OrganizationID == nil ||
			entry.OrganizationID.String() != details["organization_id"] || details["code"] != "CNY" ||
			(*entry.OrganizationID != hqID && *entry.OrganizationID != branchID) ||
			(*entry.OrganizationID == hqID) != (details["workspace_scope"] == "system") {
			t.Fatalf("币种启停审计记录错误: %+v, %+v", entry, details)
		}
		got[[2]string{details["workspace_scope"], details["enabled"]}] = true
	}
	for _, want := range [][2]string{{"system", "false"}, {"system", "true"}, {"company", "false"}} {
		if !got[want] {
			t.Fatalf("缺少审计范围和启停状态 %v", want)
		}
	}
}

func TestReferenceDataCurrencyUpdateRollsBackWhenAuditFails(t *testing.T) {
	data, cleanup := getIntegrationData(t)
	defer cleanup()
	ctx := context.Background()
	hqID, branchID := newCrossCalcOrgTree(t, data)
	repo := NewReferenceDataRepo(data)
	auditErr := errors.New("审计写入失败")
	data.db.AuditLog.Use(func(ent.Mutator) ent.Mutator {
		return ent.MutateFunc(func(context.Context, ent.Mutation) (ent.Value, error) { return nil, auditErr })
	})
	for _, id := range []uuid.UUID{hqID, branchID} {
		result, err := repo.SetCurrencyEnabled(ctx, id, "USD", false)
		if !errors.Is(err, auditErr) || result != nil {
			t.Fatalf("组织 %s 审计失败时返回 %+v, %v", id, result, err)
		}
	}
	if !data.db.Currency.Query().Where(currencyent.CodeEQ("USD")).OnlyX(ctx).Enabled ||
		len(data.db.Organization.GetX(ctx, branchID).EnabledCurrencies) != 0 {
		t.Fatal("审计失败后应回滚全局币种及公司配置")
	}
}
