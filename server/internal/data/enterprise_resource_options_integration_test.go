package data

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	resourceent "github.com/roncin/roncin-go-admin/server/internal/data/ent/enterpriseresource"
	partnerlinkent "github.com/roncin/roncin-go-admin/server/internal/data/ent/enterpriseresourcepartner"
	masterdataent "github.com/roncin/roncin-go-admin/server/internal/data/ent/masterdataitem"
)

func TestEnterpriseResourceCountryOptionsPostgres(t *testing.T) {
	d, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	ctx := t.Context()
	const name = "星海群岛"
	const nameEN = "Star Sea Fixture Islands"
	create := func(kind masterdataent.Kind, code string, order int, enabled bool) {
		d.db.MasterDataItem.Create().SetKind(kind).SetCode(code).SetName(name).SetNameEn(nameEN).
			SetSortOrder(order).SetEnabled(enabled).SaveX(ctx)
	}
	create(masterdataent.KindCountry, "FX-B", 1, true)
	create(masterdataent.KindCountry, "FX-A", 2, true)
	create(masterdataent.KindCountry, "FX-C", 1, true)
	create(masterdataent.KindCountry, "FX-DISABLED", 0, false)
	create(masterdataent.KindRegion, "FX-REGION", 0, true)
	usecase := biz.NewEnterpriseResourceUsecase(NewEnterpriseResourceRepo(d), nil)
	for _, keyword := range []string{name, "star sea fixture", "xinghaiqundao", "XHQD", "fx-"} {
		for i, code := range []string{"FX-B", "FX-C", "FX-A"} {
			items, total, err := usecase.SearchCountryOptions(ctx, " "+keyword+" ", i+1, 1)
			if err != nil || total != 3 || len(items) != 1 || *items[0] != (biz.EnterpriseResourceCountryOption{Code: code, Name: name, NameEN: nameEN}) {
				t.Fatalf("国家候选搜索或分页错误，keyword=%q page=%d items=%v total=%d err=%v", keyword, i+1, items, total, err)
			}
		}
	}
	items, total, err := usecase.SearchCountryOptions(ctx, name, 4, 1)
	if err != nil || total != 3 || len(items) != 0 {
		t.Fatalf("越过末页应保留筛选总数，items=%v total=%d err=%v", items, total, err)
	}
}

func TestEnterpriseResourcePartnerPrefillPostgres(t *testing.T) {
	d, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	ctx := t.Context()
	organization := d.db.Organization.Create().SetCode("ER-PREFILL").SetName("预填公司").SetKind("company").SetBaseCurrency("CNY").SaveX(ctx)
	other := d.db.Organization.Create().SetCode("ER-PREFILL-OTHER").SetName("其他公司").SetKind("company").SetBaseCurrency("CNY").SaveX(ctx)
	partner := d.db.Partner.Create().SetOrganizationID(organization.ID).SetCode("ER-PARTNER").SetLegalName("预填客商").
		SetNormalizedName("预填客商").SetUnifiedSocialCreditCode("91310000MA1FL7A21Q").SetRegisteredAddress("注册地址").SaveX(ctx)
	foreignPartner := d.db.Partner.Create().SetOrganizationID(other.ID).SetCode("ER-PARTNER").SetLegalName("其他公司客商").
		SetNormalizedName("其他公司客商").SaveX(ctx)
	d.db.PartnerProfile.Create().SetPartnerID(partner.ID).SetNameEn("Prefill Partner").SetCountryCode("CN").
		SetProvinceCode("310000000000").SetCityCode("310100000000").SetDistrictCode("310101000000").
		SetAddressDetail("详细地址").SetAddressEn("English address").SaveX(ctx)
	d.db.PartnerContact.Create().SetPartnerID(partner.ID).SetName("B 其他联系人").SetPhone("222").SaveX(ctx)
	d.db.PartnerContact.Create().SetPartnerID(partner.ID).SetName("A 首位联系人").SetPhone("111").SetEmail("first@example.com").SaveX(ctx)
	primary := d.db.PartnerContact.Create().SetPartnerID(partner.ID).SetName("Z 主联系人").
		SetPhone("999").SetEmail("primary@example.com").SetIsPrimary(true).SaveX(ctx)

	usecase := biz.NewEnterpriseResourceUsecase(NewEnterpriseResourceRepo(d), nil)
	for _, id := range []uuid.UUID{foreignPartner.ID, uuid.New()} {
		if got, err := usecase.GetPartnerPrefill(ctx, organization.ID, id); err != biz.ErrEnterpriseResourceNotFound || got != nil {
			t.Fatalf("当前公司不可读取该客商，id=%s got=%v err=%v", id, got, err)
		}
	}
	want := biz.EnterpriseResourcePartnerPrefill{
		PartnerID: partner.ID, Code: "ER-PARTNER", LegalName: "预填客商", NameEN: "Prefill Partner",
		UnifiedSocialCreditCode: "91310000MA1FL7A21Q", CountryCode: "CN", ProvinceCode: "310000000000",
		CityCode: "310100000000", DistrictCode: "310101000000", AddressDetail: "详细地址",
		RegisteredAddress: "注册地址", AddressEN: "English address",
		ContactName: "Z 主联系人", ContactPhone: "999", Email: "primary@example.com",
	}
	if got, err := usecase.GetPartnerPrefill(ctx, organization.ID, partner.ID); err != nil || *got != want {
		t.Fatalf("客商预填应带出主档、业务档案和主联系人，got=%+v err=%v", got, err)
	}
	primary.Update().SetIsPrimary(false).SaveX(ctx)
	want.ContactName, want.ContactPhone, want.Email = "A 首位联系人", "111", "first@example.com"
	if got, err := usecase.GetPartnerPrefill(ctx, organization.ID, partner.ID); err != nil || *got != want {
		t.Fatalf("没有主联系人时应带出首位联系人，got=%+v err=%v", got, err)
	}
	if got, err := usecase.GetPartnerPrefill(ctx, other.ID, foreignPartner.ID); err != nil || got.PartnerID != foreignPartner.ID || got.CountryCode != "" || got.ContactName != "" {
		t.Fatalf("没有业务档案或联系人时仍返回客商，got=%+v err=%v", got, err)
	}
}

func TestEnterpriseResourceReadProjectionsPostgres(t *testing.T) {
	d, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	ctx := t.Context()
	organization := d.db.Organization.Create().SetCode("ER-PROJECTION").SetName("资源公司").SetKind("company").SetBaseCurrency("CNY").SaveX(ctx)
	first := d.db.Partner.Create().SetOrganizationID(organization.ID).SetCode("ER-A").SetLegalName("关联客商甲").
		SetNormalizedName("关联客商甲").SaveX(ctx)
	second := d.db.Partner.Create().SetOrganizationID(organization.ID).SetLegalName("关联客商乙").
		SetNormalizedName("关联客商乙").SetEnabled(false).SaveX(ctx)
	const provinceCode, cityCode, districtCode = "991000000000", "991100000000", "991101000000"
	d.db.AdministrativeRegion.Create().SetCode(provinceCode).SetLevel(1).SetName("星海省").SaveX(ctx)
	d.db.AdministrativeRegion.Create().SetCode(cityCode).SetLevel(2).SetName("启明市").SetParentCode(provinceCode).SaveX(ctx)
	d.db.AdministrativeRegion.Create().SetCode(districtCode).SetLevel(3).SetName("港湾区").SetParentCode(cityCode).SetEnabled(false).SaveX(ctx)
	createAddress := func(name, district string, partnerIDs ...uuid.UUID) uuid.UUID {
		resource := d.db.EnterpriseResource.Create().SetOrganizationID(organization.ID).SetResourceType(resourceent.ResourceTypeADDRESS).
			SetShortName(name).SaveX(ctx)
		d.db.EnterpriseResourceAddress.Create().SetResourceID(resource.ID).SetCountryCode("CN").SetProvinceCode(provinceCode).
			SetCityCode(cityCode).SetDistrictCode(district).SetAddressDetail("测试地址").SaveX(ctx)
		for _, id := range partnerIDs {
			d.db.EnterpriseResourcePartner.Create().SetResourceID(resource.ID).SetPartnerID(id).
				SetResourceType(partnerlinkent.ResourceTypeADDRESS).SaveX(ctx)
		}
		return resource.ID
	}
	completeID := createAddress("完整地区", districtCode, second.ID, first.ID)
	missingID := createAddress("缺少区名", "991199000000", first.ID)

	var partnerQueries, regionQueries int
	countQueries := func(count *int) ent.InterceptFunc {
		return func(next ent.Querier) ent.Querier {
			return ent.QuerierFunc(func(ctx context.Context, query ent.Query) (ent.Value, error) {
				*count += 1
				return next.Query(ctx, query)
			})
		}
	}
	d.db.Partner.Intercept(countQueries(&partnerQueries))
	d.db.AdministrativeRegion.Intercept(countQueries(&regionQueries))
	repo := NewEnterpriseResourceRepo(d)
	items, total, err := repo.List(ctx, organization.ID, biz.EnterpriseResourceListOptions{
		ResourceType: biz.EnterpriseResourceAddressType, Page: 1, PageSize: 20,
	})
	if err != nil || total != 2 || len(items) != 2 || partnerQueries != 1 || regionQueries != 1 {
		t.Fatalf("列表应分别只查询一次客商和地区，total=%d partnerQueries=%d regionQueries=%d err=%v", total, partnerQueries, regionQueries, err)
	}
	wantPartners := map[uuid.UUID]biz.EnterpriseResourcePartnerOption{
		first.ID:  {ID: first.ID, Code: "ER-A", Name: "关联客商甲"},
		second.ID: {ID: second.ID, Name: "关联客商乙"},
	}
	check := func(item *biz.EnterpriseResource) {
		t.Helper()
		wantDistrict, wantCount := "港湾区", 2
		if item.ID == missingID {
			wantDistrict, wantCount = "", 1
		}
		address := item.Address
		if address == nil || address.ProvinceName != "星海省" || address.CityName != "启明市" || address.DistrictName != wantDistrict {
			t.Fatalf("地址地区名错误，id=%s address=%+v", item.ID, address)
		}
		if len(item.Partners) != wantCount || len(item.PartnerIDs) != wantCount {
			t.Fatalf("关联客商数量错误，id=%s partners=%v partnerIDs=%v", item.ID, item.Partners, item.PartnerIDs)
		}
		for i, id := range item.PartnerIDs {
			if *item.Partners[i] != wantPartners[id] {
				t.Fatalf("关联客商投影与 ID 顺序不一致，id=%s got=%+v want=%+v", id, item.Partners[i], wantPartners[id])
			}
		}
	}
	for _, item := range items {
		check(item)
	}
	partnerQueries, regionQueries = 0, 0
	item, err := repo.Get(ctx, organization.ID, completeID)
	if err != nil || partnerQueries != 1 || regionQueries != 1 {
		t.Fatalf("详情应分别只查询一次客商和地区，partnerQueries=%d regionQueries=%d err=%v", partnerQueries, regionQueries, err)
	}
	check(item)
}
