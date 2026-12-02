package data

import (
	"context"
	"errors"
	"testing"

	"entgo.io/ent/dialect"
	entsql "entgo.io/ent/dialect/sql"
	"github.com/DATA-DOG/go-sqlmock"
	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
)

func TestDomesticAddressRegionValidation(t *testing.T) {
	const (
		tianjin      = "120000000000"
		heping       = "120101000000"
		hebei        = "130000000000"
		shijiazhuang = "130100000000"
		changan      = "130102000000"
	)
	for _, domain := range []struct {
		name       string
		validate   func(context.Context, *ent.Tx, string, string, string) error
		invalidErr error
	}{
		{"客商", func(ctx context.Context, tx *ent.Tx, province, city, district string) error {
			return validatePartnerProfileRegions(ctx, tx, &biz.PartnerProfile{
				CountryCode: "CN", ProvinceCode: province, CityCode: city, DistrictCode: district,
			})
		}, biz.ErrPartnerInvalidArgument},
		{"企业资源", func(ctx context.Context, tx *ent.Tx, province, city, district string) error {
			return validateEnterpriseAddressRegions(ctx, tx, &biz.EnterpriseResourceAddress{
				CountryCode: "CN", ProvinceCode: province, CityCode: city, DistrictCode: district,
			})
		}, biz.ErrEnterpriseResourceInvalidArgument},
	} {
		for _, tc := range []struct {
			name, province, city, district, districtParent string
			valid                                          bool
		}{
			{"天津和平区", tianjin, "", heping, tianjin, true},
			{"河北石家庄长安区", hebei, shijiazhuang, changan, shijiazhuang, true},
			{"仅传区县", "", "", heping, "", false},
			{"仅传城市", "", shijiazhuang, "", "", false},
			{"跨省直挂", tianjin, "", changan, tianjin, false},
			{"跨省错挂到市", hebei, shijiazhuang, heping, shijiazhuang, false},
			{"普通区县跳过市级", hebei, "", changan, hebei, false},
		} {
			t.Run(domain.name+"/"+tc.name, func(t *testing.T) {
				db, mock, err := sqlmock.New()
				if err != nil {
					t.Fatal(err)
				}
				client := ent.NewClient(ent.Driver(entsql.OpenDB(dialect.Postgres, db)))
				defer client.Close()
				data := &Data{db: client, sqlDB: db}
				mock.ExpectBegin()
				if tc.province != "" {
					mock.ExpectQuery(`FROM "administrative_regions".*"enabled"`).WithArgs(tc.province, 1).
						WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(uuid.New()))
				}
				if tc.city != "" && tc.province != "" {
					mock.ExpectQuery(`FROM "administrative_regions".*"parent_code" = \$3`).WithArgs(tc.city, 2, tc.province).
						WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(uuid.New()))
				}
				if tc.districtParent != "" {
					rows := sqlmock.NewRows([]string{"id"})
					if tc.valid {
						rows.AddRow(uuid.New())
					}
					mock.ExpectQuery(`FROM "administrative_regions".*"parent_code" = \$3`).WithArgs(tc.district, 3, tc.districtParent).
						WillReturnRows(rows)
				}
				var wantErr error
				if tc.valid {
					mock.ExpectCommit()
				} else {
					mock.ExpectRollback()
					wantErr = domain.invalidErr
				}
				ctx := t.Context()
				err = data.WithTx(ctx, func(tx *ent.Tx) error {
					return domain.validate(ctx, tx, tc.province, tc.city, tc.district)
				})
				if !errors.Is(err, wantErr) {
					t.Errorf("地址校验返回 %v，预期 %v", err, wantErr)
				}
				if err := mock.ExpectationsWereMet(); err != nil {
					t.Fatal(err)
				}
			})
		}
	}
}

func TestDomesticAddressRegionSavePostgres(t *testing.T) {
	d, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	ctx := t.Context()
	fixture := newCreditPartnerFixture(t, d)
	d.db.Membership.Create().SetUserID(fixture.actorID).SetOrganizationID(fixture.organizationID).SetEnabled(true).SaveX(ctx)
	partners := biz.NewPartnerUsecase(NewPartnerRepo(d))
	resources := biz.NewEnterpriseResourceUsecase(NewEnterpriseResourceRepo(d), nil)
	const (
		tianjin      = "120000000000"
		heping       = "120101000000"
		hebei        = "130000000000"
		shijiazhuang = "130100000000"
		changan      = "130102000000"
	)
	for _, region := range []struct {
		code, name, parent string
		level              int
	}{
		{tianjin, "天津市", "", 1},
		{heping, "和平区", tianjin, 3},
		{hebei, "河北省", "", 1},
		{shijiazhuang, "石家庄市", hebei, 2},
		{changan, "长安区", shijiazhuang, 3},
	} {
		builder := d.db.AdministrativeRegion.Create().SetCode(region.code).SetName(region.name).SetLevel(region.level)
		if region.parent != "" {
			builder.SetParentCode(region.parent)
		}
		builder.SaveX(ctx)
	}
	partnerInput := &biz.Partner{
		LegalName: "行政区划测试客商", Roles: []*biz.PartnerRole{{Type: biz.PartnerRoleCustomer, Enabled: true}},
		Profile:     &biz.PartnerProfile{CountryCode: "CN", ProvinceCode: hebei, CityCode: shijiazhuang, DistrictCode: changan},
		Assignments: testPartnerCustomerStaff(fixture.actorID),
	}
	resourceInput := &biz.EnterpriseResource{
		ResourceType: biz.EnterpriseResourceAddressType, ShortName: "行政区划测试地址", Enabled: true,
		Address: &biz.EnterpriseResourceAddress{CountryCode: "CN", ProvinceCode: hebei, CityCode: shijiazhuang, DistrictCode: changan, AddressDetail: "测试地址"},
	}
	orgID, actorID := fixture.organizationID, fixture.actorID
	partner, err := partners.Create(ctx, orgID, actorID, partnerInput, biz.PartnerSettlementRuleWriteAccess{})
	if err != nil {
		t.Fatalf("保存普通省市区客商失败: %v", err)
	}
	resource, err := resources.Create(ctx, orgID, actorID, resourceInput)
	if err != nil {
		t.Fatalf("保存普通省市区资源失败: %v", err)
	}
	assertRegions := func(partner *biz.Partner, resource *biz.EnterpriseResource, province, city, district string) {
		t.Helper()
		profile, address := partner.Profile, resource.Address
		if profile == nil || profile.ProvinceCode != province || profile.CityCode != city || profile.DistrictCode != district {
			t.Errorf("客商保存的行政区划错误: %+v", profile)
		}
		if address == nil || address.ProvinceCode != province || address.CityCode != city || address.DistrictCode != district {
			t.Errorf("企业资源保存的行政区划错误: %+v", address)
		}
	}
	assertRegions(partner, resource, hebei, shijiazhuang, changan)

	partnerInput.Profile.ProvinceCode, partnerInput.Profile.CityCode, partnerInput.Profile.DistrictCode = tianjin, "", heping
	resourceInput.Address.ProvinceCode, resourceInput.Address.CityCode, resourceInput.Address.DistrictCode = tianjin, "", heping
	updatePartner := biz.PartnerUpdateInput{Partner: partnerInput, WriteDomesticAddress: true}
	partner, err = partners.Update(ctx, orgID, actorID, partner.ID, updatePartner, biz.PartnerSettlementRuleWriteAccess{})
	if err != nil {
		t.Fatalf("保存天津直挂区县客商失败: %v", err)
	}
	resource, err = resources.Update(ctx, orgID, actorID, resource.ID, resourceInput)
	if err != nil {
		t.Fatalf("保存天津直挂区县资源失败: %v", err)
	}
	assertRegions(partner, resource, tianjin, "", heping)

	partnerInput.Profile.DistrictCode = changan
	resourceInput.Address.DistrictCode = changan
	if _, err := partners.Update(ctx, orgID, actorID, partner.ID, updatePartner, biz.PartnerSettlementRuleWriteAccess{}); !errors.Is(err, biz.ErrPartnerInvalidArgument) {
		t.Errorf("客商应拒绝跨省区县，实际错误: %v", err)
	}
	if _, err := resources.Update(ctx, orgID, actorID, resource.ID, resourceInput); !errors.Is(err, biz.ErrEnterpriseResourceInvalidArgument) {
		t.Errorf("企业资源应拒绝跨省区县，实际错误: %v", err)
	}
}
