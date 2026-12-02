package data

import (
	"encoding/json"
	"fmt"
	"net/http"
	"reflect"
	"slices"
	"testing"
	"time"

	khttp "github.com/go-kratos/kratos/v3/transport/http"
	"github.com/google/uuid"
	resourcev1 "github.com/roncin/roncin-go-admin/server/api/enterprise_resource/v1"
	partnerv1 "github.com/roncin/roncin-go-admin/server/api/partner/v1"
	"github.com/roncin/roncin-go-admin/server/internal/access"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	auditent "github.com/roncin/roncin-go-admin/server/internal/data/ent/auditlog"
	partnerent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partner"
	"github.com/roncin/roncin-go-admin/server/internal/server"
	"github.com/roncin/roncin-go-admin/server/internal/service"
)

func enterpriseResourcesBatchHTTP(t *testing.T, d *Data) *khttp.Server {
	t.Helper()
	if _, err := SyncPermissionManifest(t.Context(), d.sqlDB); err != nil {
		t.Fatal(err)
	}
	policy := &biz.SessionPolicy{CookieName: "wave-one-session", TTL: time.Hour}
	auth := biz.NewAuthUsecase(NewAuthRepo(d), policy, nil, nil)
	partners := biz.NewPartnerUsecase(NewPartnerRepo(d))
	shipmentPresets := biz.NewPartnerShippingPresetUsecase(NewPartnerShippingPresetRepo(d))
	resources := biz.NewEnterpriseResourceUsecase(NewEnterpriseResourceRepo(d), nil)
	srv := khttp.NewServer(khttp.Middleware(server.Authorization(auth, policy, nil, partners, nil), server.RequiredFieldsValidator()))
	partnerv1.RegisterPartnerServiceHTTPServer(srv, service.NewPartnerService(partners, nil, nil, nil, nil, shipmentPresets, nil))
	resourcev1.RegisterEnterpriseResourceServiceHTTPServer(srv, service.NewEnterpriseResourceService(resources))
	return srv
}

func TestPartnerExcelOverwritePreservesAggregatePostgresHTTP(t *testing.T) {
	d, cleanup := getIntegrationData(t)
	defer cleanup()
	f := newCreditPartnerFixture(t, d)
	ctx := t.Context()
	srv := enterpriseResourcesBatchHTTP(t, d)
	actorFixture := &feeSupplementPostgresFixture{data: d, ctx: ctx}
	editorToken, editor, _ := waveOneActor(t, actorFixture, f.organizationID, "excel-editor", access.PartnerRead, access.PartnerImport, access.PartnerUpdate)
	importToken, _, _ := waveOneActor(t, actorFixture, f.organizationID, "excel-import-only", access.PartnerRead, access.PartnerImport)

	const creditCode = "91310000MA1FL7A21Q"
	uc := biz.NewPartnerUsecase(NewPartnerRepo(d))
	created, err := uc.Create(ctx, f.organizationID, editor.ID, &biz.Partner{
		Code: "EXCEL-EXISTING", LegalName: "原单位名称", UnifiedSocialCreditCode: creditCode,
		RegisteredAddress: "原注册地址", IsCasual: true,
		Roles: []*biz.PartnerRole{{Type: biz.PartnerRoleCustomer, Enabled: true}, {Type: biz.PartnerRoleSupplier}},
		Contacts: []*biz.PartnerContact{
			{Name: "原主联系人", Phone: "111", Email: "original@example.com", Note: "非模板备注", IsPrimary: true},
			{Name: "其他联系人", Phone: "222", Note: "其他联系人备注"},
		},
		Aliases:     []*biz.PartnerAlias{{AliasName: "企业别名"}},
		Profile:     &biz.PartnerProfile{NameEN: "Original Partner", CountryCode: "US", AddressEN: "Original address", Remark: "扩展档案备注"},
		Assignments: testPartnerCustomerStaff(editor.ID),
	}, biz.PartnerSettlementRuleWriteAccess{})
	if err != nil {
		t.Fatal(err)
	}
	before, err := uc.SetEnabled(ctx, f.organizationID, editor.ID, created.ID, false)
	if err != nil {
		t.Fatal(err)
	}
	auditsBefore := d.db.AuditLog.Query().CountX(ctx)
	const match = `{"code":"EXCEL-EXISTING","legalName":"模板更新的名称","unifiedSocialCreditCode":"","registeredAddress":"","contacts":[{"phone":"333","isPrimary":true}]}`
	const newItem = `{"code":"EXCEL-NEW","legalName":"模板的新档案"}`
	const path = "/api/v1/partners/import"
	for _, items := range []string{match, newItem + "," + match, newItem} {
		payload := fmt.Sprintf(`{"source":"EXCEL","mode":2,"defaultRole":2,"items":[%s]}`, items)
		waveOneRequestJSON(t, srv, importToken, http.MethodPost, path, []byte(payload), http.StatusForbidden, nil)
	}
	payload := fmt.Sprintf(`{"source":"EXCEL","mode":1,"defaultRole":2,"items":[%s,%s]}`, newItem, match)
	waveOneRequestJSON(t, srv, importToken, http.MethodPost, path, []byte(payload), http.StatusConflict, nil)
	afterDenied, err := uc.Get(ctx, f.organizationID, created.ID)
	if err != nil || !reflect.DeepEqual(before, afterDenied) ||
		d.db.Partner.Query().Where(partnerent.CodeEQ("EXCEL-NEW")).ExistX(ctx) ||
		d.db.AuditLog.Query().CountX(ctx) != auditsBefore {
		t.Fatalf("拒绝的导入不得写入新档案、旧档案或成功审计: %+v %v", afterDenied, err)
	}

	var response partnerv1.ImportPartnersResponse
	payload = fmt.Sprintf(`{"source":"EXCEL","mode":2,"defaultRole":3,"items":[%s,%s]}`, newItem, match)
	waveOneRequestJSON(t, srv, editorToken, http.MethodPost, path, []byte(payload), http.StatusOK, &response)
	if response.GetCreatedCount() != 1 || response.GetUpdatedCount() != 1 {
		t.Fatalf("导入计数错误: %v", &response)
	}
	after, err := uc.Get(ctx, f.organizationID, created.ID)
	if err != nil {
		t.Fatal(err)
	}
	if after.LegalName != "模板更新的名称" || after.Enabled || !after.IsCasual ||
		after.UnifiedSocialCreditCode != creditCode || after.RegisteredAddress != before.RegisteredAddress ||
		!reflect.DeepEqual(after.Profile, before.Profile) || !reflect.DeepEqual(after.Aliases, before.Aliases) ||
		!reflect.DeepEqual(after.Assignments, before.Assignments) || !reflect.DeepEqual(after.Roles, before.Roles) {
		t.Fatalf("覆盖写入范围错误: %+v", after)
	}
	if len(after.Contacts) != 2 || after.Contacts[0].ID != before.Contacts[0].ID ||
		after.Contacts[0].Phone != "333" || after.Contacts[0].Name != before.Contacts[0].Name ||
		after.Contacts[0].Email != before.Contacts[0].Email || after.Contacts[0].Note != before.Contacts[0].Note ||
		!reflect.DeepEqual(after.Contacts[1], before.Contacts[1]) {
		t.Fatalf("覆盖应就地更新主联系人已填写字段: %+v", after.Contacts)
	}
	newPartner := d.db.Partner.Query().Where(partnerent.CodeEQ("EXCEL-NEW")).WithRoles().OnlyX(ctx)
	if len(newPartner.Edges.Roles) != 1 || newPartner.Edges.Roles[0].RoleType.String() != string(biz.PartnerRoleForeignAgent) {
		t.Fatalf("默认角色应只用于新档案: %+v", newPartner.Edges.Roles)
	}
	noRole := fmt.Sprintf(`{"source":"EXCEL","mode":2,"items":[%s]}`, match)
	waveOneRequestJSON(t, srv, editorToken, http.MethodPost, path, []byte(noRole), http.StatusOK, nil)
	const explicitRoles = `{"source":"EXCEL","mode":2,"items":[{"code":"EXCEL-EXISTING","legalName":"模板更新的名称","roles":[{"type":2,"enabled":true},{"type":3,"enabled":true}]}]}`
	waveOneRequestJSON(t, srv, editorToken, http.MethodPost, path, []byte(explicitRoles), http.StatusOK, nil)
	after, err = uc.Get(ctx, f.organizationID, created.ID)
	if err != nil {
		t.Fatal(err)
	}
	roleStates := map[biz.PartnerRoleType]bool{}
	for _, role := range after.Roles {
		roleStates[role.Type] = role.Enabled
	}
	if len(roleStates) != 3 || !roleStates[biz.PartnerRoleCustomer] || roleStates[biz.PartnerRoleSupplier] || !roleStates[biz.PartnerRoleForeignAgent] {
		t.Fatalf("角色列应只补充缺少的角色: %+v", roleStates)
	}
	const createOnly = `{"source":"EXCEL","mode":1,"defaultRole":1,"items":[{"code":"EXCEL-ONLY","legalName":"仅导入权新档案"}]}`
	waveOneRequestJSON(t, srv, importToken, http.MethodPost, path, []byte(createOnly), http.StatusOK, nil)
}

func TestEnterpriseResourceAddressRelationsPostgresHTTP(t *testing.T) {
	d, cleanup := getIntegrationData(t)
	defer cleanup()
	f := newCreditPartnerFixture(t, d)
	srv := enterpriseResourcesBatchHTTP(t, d)
	actorFixture := &feeSupplementPostgresFixture{data: d, ctx: t.Context()}
	token, actor, _ := waveOneActor(t, actorFixture, f.organizationID, "address-editor",
		access.EnterpriseResourceRead, access.EnterpriseResourceCreate, access.EnterpriseResourceUpdate)
	_, other, _ := waveOneActor(t, actorFixture, f.organizationID, "address-assignee")
	const path = "/api/v1/enterprise-resources"
	body := func(relations string) []byte {
		return []byte(`{"resource":{"resourceType":1,"shortName":"提货仓","enabled":true,"address":{"countryCode":"US","addressDetail":"100 Main St"}` + relations + `}}`)
	}
	links := func(addressType resourcev1.EnterpriseAddressType, actorID uuid.UUID) string {
		return fmt.Sprintf(`,"addressTypes":{"values":[%d]},"assigneeIds":{"values":[%q]}`, addressType, actorID.String())
	}
	const pickup = resourcev1.EnterpriseAddressType_ENTERPRISE_ADDRESS_TYPE_PICKUP
	const delivery = resourcev1.EnterpriseAddressType_ENTERPRISE_ADDRESS_TYPE_DELIVERY
	var created resourcev1.CreateEnterpriseResourceResponse
	waveOneRequestJSON(t, srv, token, http.MethodPost, path, body(links(pickup, actor.ID)), http.StatusOK, &created)
	resourcePath := path + "/" + created.GetData().GetId()
	for _, tc := range []struct {
		name, relations string
		types           []resourcev1.EnterpriseAddressType
		assignees       []string
	}{
		{"缺省保留", "", []resourcev1.EnterpriseAddressType{pickup}, []string{actor.ID.String()}},
		{"显式清空", `,"addressTypes":{"values":[]},"assigneeIds":{"values":[]}`, nil, nil},
		{"非空更新", links(delivery, other.ID), []resourcev1.EnterpriseAddressType{delivery}, []string{other.ID.String()}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var updated resourcev1.UpdateEnterpriseResourceResponse
			waveOneRequestJSON(t, srv, token, http.MethodPut, resourcePath, body(tc.relations), http.StatusOK, &updated)
			var reopened resourcev1.GetEnterpriseResourceResponse
			waveOneRequest(t, srv, token, http.MethodGet, resourcePath, nil, http.StatusOK, &reopened)
			for _, result := range []*resourcev1.EnterpriseResource{updated.GetData(), reopened.GetData()} {
				if !slices.Equal(result.GetAddressTypes(), tc.types) || !slices.Equal(result.GetAssigneeIds(), tc.assignees) {
					t.Fatalf("地址关系不匹配: %v", result)
				}
			}
		})
	}
}

func TestPartnerProfileSaveAndEnabledAuditPostgresHTTP(t *testing.T) {
	d, cleanup := getIntegrationData(t)
	defer cleanup()
	f := newCreditPartnerFixture(t, d)
	ctx := t.Context()
	srv := enterpriseResourcesBatchHTTP(t, d)
	actorFixture := &feeSupplementPostgresFixture{data: d, ctx: ctx}
	token, actor, _ := waveOneActor(t, actorFixture, f.organizationID, "partner-editor", access.PartnerRead, access.PartnerUpdate)
	readerToken, _, _ := waveOneActor(t, actorFixture, f.organizationID, "partner-reader", access.PartnerRead)
	uc := biz.NewPartnerUsecase(NewPartnerRepo(d))
	const creditCode = "91310000MA1FL7A21Q"
	created, err := uc.Create(ctx, f.organizationID, actor.ID, &biz.Partner{
		Code: "MULTI-ROLE", LegalName: "原共享抬头", UnifiedSocialCreditCode: creditCode,
		RegisteredAddress: "原注册地", IsCasual: true,
		Roles: []*biz.PartnerRole{
			{Type: biz.PartnerRoleCustomer, Enabled: true},
			{Type: biz.PartnerRoleSupplier, Enabled: true},
			{Type: biz.PartnerRoleForeignAgent, Enabled: true},
		},
		Profile: &biz.PartnerProfile{NameEN: "Original English Name", AddressDetail: "原国内详细地址",
			Nature: "原档案性质", CustomerTypes: []biz.PartnerCustomerType{biz.PartnerCustomerDirect}},
		Assignments: testPartnerCustomerStaff(actor.ID),
	}, biz.PartnerSettlementRuleWriteAccess{})
	if err != nil {
		t.Fatal(err)
	}
	path := "/api/v1/partners/" + created.ID.String()
	toggle := func(token, body string, code int) {
		t.Helper()
		waveOneRequestJSON(t, srv, token, http.MethodPut, path+"/enabled", []byte(body), code, nil)
	}
	toggle(readerToken, `{"enabled":false}`, http.StatusForbidden)
	toggle(token, `{}`, http.StatusBadRequest)
	toggle(token, `{"enabled":false}`, http.StatusOK)
	var updated partnerv1.UpdatePartnerResponse
	assignments := fmt.Sprintf(`"assignments":[{"role":"PARTNER_ASSIGNMENT_ROLE_OPERATOR","userId":%[1]q},{"role":"PARTNER_ASSIGNMENT_ROLE_SALES","userId":%[1]q},{"role":"PARTNER_ASSIGNMENT_ROLE_CUSTOMER_SERVICE","userId":%[1]q}]`, actor.ID.String())
	foreignPayload := []byte(`{"code":"MULTI-ROLE","legalName":"New Name","profile":{"addressEn":"New English Address"},` + assignments + `}`)
	waveOneRequestJSON(t, srv, token, http.MethodPut, path, foreignPayload, http.StatusOK, &updated)
	got := updated.GetData()
	if got.GetEnabled() || !got.GetIsCasual() || got.GetUnifiedSocialCreditCode() != creditCode ||
		got.GetLegalName() != "New Name" || got.GetRegisteredAddress() != created.RegisteredAddress ||
		got.GetProfile().GetNameEn() != created.Profile.NameEN || got.GetProfile().GetAddressDetail() != created.Profile.AddressDetail ||
		got.GetProfile().GetNature() != created.Profile.Nature || got.GetProfile().GetAddressEn() != "New English Address" ||
		len(got.GetProfile().GetCustomerTypes()) != 1 || len(got.GetRoles()) != 3 {
		t.Fatalf("国外代理保存覆盖隐藏字段或主档停用状态: %v", got)
	}
	for _, role := range got.GetRoles() {
		if !role.GetEnabled() {
			t.Fatalf("主档保存改变角色状态: %v", role)
		}
	}
	toggle(token, `{"enabled":true}`, http.StatusOK)
	var reopened partnerv1.GetPartnerResponse
	waveOneRequest(t, srv, token, http.MethodGet, path, nil, http.StatusOK, &reopened)
	if !reopened.GetData().GetEnabled() {
		t.Fatal("主档重新启用未持久化")
	}
	audits := d.db.AuditLog.Query().Where(auditent.ActionEQ("partner.enabled.set"), auditent.ResourceIDEQ(created.ID.String())).
		Order(auditent.ByCreatedAt()).AllX(ctx)
	if len(audits) != 2 {
		t.Fatalf("两次有效启停应各留一条审计: %+v", audits)
	}
	for i, enabled := range []string{"false", "true"} {
		var details map[string]string
		record := audits[i]
		if err := json.Unmarshal(record.Details, &details); err != nil {
			t.Fatal(err)
		}
		if details["enabled"] != enabled || details["previous_enabled"] == enabled || details["previous_enabled"] == "" ||
			record.UserID == nil || *record.UserID != actor.ID {
			t.Fatalf("启停应记录操作人和前后状态: %+v %v", record, details)
		}
	}
	domesticPayload := `{"code":"MULTI-ROLE","legalName":"New Name","unifiedSocialCreditCode":"","isCasual":false,` + assignments + `}`
	waveOneRequestJSON(t, srv, token, http.MethodPut, path, []byte(domesticPayload), http.StatusOK, &updated)
	if updated.GetData().GetUnifiedSocialCreditCode() != "" || updated.GetData().GetIsCasual() {
		t.Fatalf("显式清空信用代码或取消散客标识失败: %v", updated.GetData())
	}
}

func TestPartnerShippingPresetSharedWriteIsolationPostgresHTTP(t *testing.T) {
	d, cleanup := getIntegrationData(t)
	defer cleanup()
	f := newCreditPartnerFixture(t, d)
	a, _ := f.newCreditPartner("共享主体甲")
	b, _ := f.newCreditPartner("共享主体乙")
	c, _ := f.newCreditPartner("未关联客商")
	srv := enterpriseResourcesBatchHTTP(t, d)
	actorFixture := &feeSupplementPostgresFixture{data: d, ctx: t.Context()}
	presetToken, _, _ := waveOneActor(t, actorFixture, f.organizationID, "preset-operator",
		access.PartnerShippingPresetRead, access.PartnerShippingPresetUpdate)
	editorToken, _, _ := waveOneActor(t, actorFixture, f.organizationID, "shared-resource-editor",
		access.PartnerShippingPresetRead, access.PartnerShippingPresetUpdate, access.EnterpriseResourceRead,
		access.EnterpriseResourceCreate, access.EnterpriseResourceUpdate)
	const resourcePath = "/api/v1/enterprise-resources"
	createBody := fmt.Sprintf(`{"resource":{"resourceType":5,"shortName":"共享主体","enabled":true,"party":{"companyName":"Original Company","countryCode":"CN"},"partnerAssociations":{"partnerIds":[%q,%q]}}}`, a.String(), b.String())
	var created resourcev1.CreateEnterpriseResourceResponse
	waveOneRequestJSON(t, srv, editorToken, http.MethodPost, resourcePath, []byte(createBody), http.StatusOK, &created)
	id := created.GetData().GetId()
	presetsPath := func(partnerID uuid.UUID) string {
		return "/api/v1/partners/" + partnerID.String() + "/shipping-presets"
	}
	update := func(token string, partnerID uuid.UUID, body string, code int) {
		t.Helper()
		waveOneRequestJSON(t, srv, token, http.MethodPut, presetsPath(partnerID)+"/"+id, []byte(body), code, nil)
	}
	read := func(partnerID uuid.UUID) *partnerv1.PartnerShippingPreset {
		t.Helper()
		var response partnerv1.ListPartnerShippingPresetsResponse
		waveOneRequest(t, srv, presetToken, http.MethodGet, presetsPath(partnerID), nil, http.StatusOK, &response)
		if len(response.GetData()) != 1 || response.GetData()[0].GetId() != id {
			t.Fatalf("共享资源查询不匹配: %v", &response)
		}
		return response.GetData()[0]
	}
	assertBoth := func(title string, enabled, aDefault, bDefault bool) {
		t.Helper()
		for _, entry := range []struct {
			partnerID   uuid.UUID
			wantDefault bool
		}{{a, aDefault}, {b, bDefault}} {
			got := read(entry.partnerID)
			if !got.GetShared() || got.GetTitle() != title || got.GetEnabled() != enabled || got.GetIsDefault() != entry.wantDefault {
				t.Fatalf("共享状态不匹配: %v", got)
			}
		}
	}

	update(presetToken, a, `{"isDefault":true}`, http.StatusOK)
	update(presetToken, b, `{"isDefault":true}`, http.StatusOK)
	update(presetToken, c, `{"isDefault":true}`, http.StatusNotFound)
	update(presetToken, a, `{"preset":{"presetType":1,"title":"越权修改","enabled":true,"party":{"companyName":"Unauthorized","countryCode":"CN"}}}`, http.StatusForbidden)
	update(presetToken, a, `{"enabled":false}`, http.StatusForbidden)
	update(editorToken, a, `{"preset":{"presetType":2,"title":"错误类型","enabled":true,"party":{"companyName":"Wrong Type","countryCode":"CN"}}}`, http.StatusBadRequest)
	assertBoth("共享主体", true, true, true)
	if read(b).GetParty().GetCompanyName() != "Original Company" {
		t.Fatal("拒绝的编辑不得改动其他客商的主体内容")
	}
	update(presetToken, a, `{"isDefault":false}`, http.StatusOK)
	assertBoth("共享主体", true, false, true)
	update(presetToken, a, `{"isDefault":true}`, http.StatusOK)

	update(editorToken, a, `{"preset":{"presetType":1,"title":"授权修改","enabled":true,"isDefault":true,"party":{"companyName":"Updated Company","countryCode":"CN"}}}`, http.StatusOK)
	assertBoth("授权修改", true, true, true)
	if read(b).GetParty().GetCompanyName() != "Updated Company" {
		t.Fatal("有配置编辑权时，共用内容应在两方同步")
	}
	update(editorToken, a, `{"enabled":false}`, http.StatusOK)
	assertBoth("授权修改", false, false, false)
	update(presetToken, b, `{"isDefault":true}`, http.StatusBadRequest)

	update(editorToken, a, `{"enabled":true}`, http.StatusOK)
	update(presetToken, a, `{"isDefault":true}`, http.StatusOK)
	update(presetToken, b, `{"isDefault":true}`, http.StatusOK)
	configDisabled := []byte(`{"resource":{"resourceType":5,"shortName":"授权修改","enabled":false,"party":{"companyName":"Updated Company","countryCode":"CN"}}}`)
	waveOneRequestJSON(t, srv, editorToken, http.MethodPut, resourcePath+"/"+id, configDisabled, http.StatusOK, nil)
	assertBoth("授权修改", false, false, false)

	update(editorToken, a, `{"enabled":true}`, http.StatusOK)
	update(presetToken, a, `{"isDefault":true}`, http.StatusOK)
	update(presetToken, b, `{"isDefault":true}`, http.StatusOK)
	waveOneRequest(t, srv, presetToken, http.MethodDelete, presetsPath(a)+"/"+id, nil, http.StatusOK, nil)
	var removed partnerv1.ListPartnerShippingPresetsResponse
	waveOneRequest(t, srv, presetToken, http.MethodGet, presetsPath(a), nil, http.StatusOK, &removed)
	remaining := read(b)
	if len(removed.GetData()) != 0 || remaining.GetShared() || !remaining.GetEnabled() || !remaining.GetIsDefault() ||
		remaining.GetParty().GetCompanyName() != "Updated Company" {
		t.Fatalf("解除只应移除本客商关系: 剩余客商 %v, 本客商 %v", remaining, &removed)
	}
}
