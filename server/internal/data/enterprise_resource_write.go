package data

import (
	"cmp"
	"context"
	"strings"

	"entgo.io/ent/dialect/sql"
	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	regionent "github.com/roncin/roncin-go-admin/server/internal/data/ent/administrativeregion"
	resourceent "github.com/roncin/roncin-go-admin/server/internal/data/ent/enterpriseresource"
	addressent "github.com/roncin/roncin-go-admin/server/internal/data/ent/enterpriseresourceaddress"
	addresstypeent "github.com/roncin/roncin-go-admin/server/internal/data/ent/enterpriseresourceaddresstype"
	assigneeent "github.com/roncin/roncin-go-admin/server/internal/data/ent/enterpriseresourceassignee"
	partnerlinkent "github.com/roncin/roncin-go-admin/server/internal/data/ent/enterpriseresourcepartner"
	partyent "github.com/roncin/roncin-go-admin/server/internal/data/ent/enterpriseresourceparty"
	remarkent "github.com/roncin/roncin-go-admin/server/internal/data/ent/enterpriseresourceremark"
	"github.com/roncin/roncin-go-admin/server/internal/platform/searchtext"
)

func (r *enterpriseResourceRepo) Create(ctx context.Context, organizationID, actorID uuid.UUID, input *biz.EnterpriseResource, audit *biz.AuditEvent) (*biz.EnterpriseResource, error) {
	var created *ent.EnterpriseResource
	if err := r.data.WithTx(ctx, func(tx *ent.Tx) error {
		var err error
		created, err = createEnterpriseResource(ctx, tx, organizationID, actorID, input)
		if err != nil {
			return err
		}
		audit.ResourceID = created.ID.String()
		audit.Details["resource.id"] = created.ID.String()
		return writeAudit(ctx, tx.AuditLog, audit)
	}); err != nil {
		return nil, err
	}
	return r.Get(ctx, organizationID, created.ID)
}

func createEnterpriseResource(ctx context.Context, tx *ent.Tx, organizationID, actorID uuid.UUID, input *biz.EnterpriseResource) (*ent.EnterpriseResource, error) {
	if err := validateEnterpriseResourceRelations(ctx, tx, organizationID, input); err != nil {
		return nil, err
	}
	created, err := tx.EnterpriseResource.Create().SetOrganizationID(organizationID).SetResourceType(resourceent.ResourceType(input.ResourceType)).SetShortName(input.ShortName).SetEnabled(input.Enabled).SetSortOrder(input.SortOrder).SetCreatedBy(actorID).SetUpdatedBy(actorID).Save(ctx)
	if err != nil {
		return nil, err
	}
	if err := createEnterpriseResourceDetail(ctx, tx, created.ID, organizationID, actorID, input); err != nil {
		return nil, err
	}
	if err := replaceEnterpriseResourceRelations(ctx, tx, created.ID, input.ResourceType, input.PartnerIDs, input.AssigneeIDs, input.AddressTypes); err != nil {
		return nil, err
	}
	return created, nil
}

func (r *enterpriseResourceRepo) Update(ctx context.Context, organizationID, actorID, id uuid.UUID, input *biz.EnterpriseResource, audit *biz.AuditEvent) (*biz.EnterpriseResource, error) {
	if err := r.data.WithTx(ctx, func(tx *ent.Tx) error {
		existing, err := tx.EnterpriseResource.Query().Where(resourceent.IDEQ(id), resourceent.OrganizationIDEQ(organizationID)).ForUpdate().Only(ctx)
		if err != nil {
			return mapEntError(err, biz.ErrEnterpriseResourceNotFound, nil)
		}
		if biz.EnterpriseResourceType(existing.ResourceType) != input.ResourceType {
			return biz.ErrEnterpriseResourceInvalidArgument
		}
		if err := validateEnterpriseResourceRelations(ctx, tx, organizationID, input); err != nil {
			return err
		}
		if _, err := existing.Update().SetShortName(input.ShortName).SetEnabled(input.Enabled).SetSortOrder(input.SortOrder).SetUpdatedBy(actorID).Save(ctx); err != nil {
			return err
		}
		if err := updateEnterpriseResourceDetail(ctx, tx, id, organizationID, input); err != nil {
			return err
		}
		if input.PartnerIDs != nil || input.AssigneeIDs != nil || input.AddressTypes != nil {
			if err := replaceEnterpriseResourceRelations(ctx, tx, id, input.ResourceType, input.PartnerIDs, input.AssigneeIDs, input.AddressTypes); err != nil {
				return err
			}
		}
		if !input.Enabled {
			if err := clearEnterpriseResourceDefaults(ctx, tx, id); err != nil {
				return err
			}
		}
		return writeAudit(ctx, tx.AuditLog, audit)
	}); err != nil {
		return nil, err
	}
	return r.Get(ctx, organizationID, id)
}

func clearEnterpriseResourceDefaults(ctx context.Context, tx *ent.Tx, id uuid.UUID) error {
	_, err := tx.EnterpriseResourcePartner.Update().Where(partnerlinkent.ResourceIDEQ(id), partnerlinkent.IsDefaultEQ(true)).SetIsDefault(false).Save(ctx)
	return err
}

func (r *enterpriseResourceRepo) Delete(ctx context.Context, organizationID, id uuid.UUID, audit *biz.AuditEvent) error {
	return r.data.WithTx(ctx, func(tx *ent.Tx) error {
		item, err := tx.EnterpriseResource.Query().Where(resourceent.IDEQ(id), resourceent.OrganizationIDEQ(organizationID)).Only(ctx)
		if err != nil {
			return mapEntError(err, biz.ErrEnterpriseResourceNotFound, nil)
		}
		audit.Details["resource.type"] = string(item.ResourceType)
		imageObjectKey := ""
		if item.ResourceType == resourceent.ResourceType(biz.EnterpriseResourceImageType) {
			image, imageErr := tx.EnterpriseResourceImage.Query().Where(func(s *sql.Selector) { s.Where(sql.EQ(s.C("resource_id"), id)) }).Only(ctx)
			if imageErr != nil {
				return imageErr
			}
			imageObjectKey = image.ObjectKey
		}
		for _, deleteRows := range []func(context.Context) (int, error){
			func(ctx context.Context) (int, error) {
				return tx.EnterpriseResourcePartner.Delete().Where(partnerlinkent.ResourceIDEQ(id)).Exec(ctx)
			},
			func(ctx context.Context) (int, error) {
				return tx.EnterpriseResourceAssignee.Delete().Where(assigneeent.ResourceIDEQ(id)).Exec(ctx)
			},
			func(ctx context.Context) (int, error) {
				return tx.EnterpriseResourceAddressType.Delete().Where(addresstypeent.ResourceIDEQ(id)).Exec(ctx)
			},
			func(ctx context.Context) (int, error) {
				return tx.EnterpriseResourceAddress.Delete().Where(func(s *sql.Selector) { s.Where(sql.EQ(s.C("resource_id"), id)) }).Exec(ctx)
			},
			func(ctx context.Context) (int, error) {
				return tx.EnterpriseResourceRemark.Delete().Where(func(s *sql.Selector) { s.Where(sql.EQ(s.C("resource_id"), id)) }).Exec(ctx)
			},
			func(ctx context.Context) (int, error) {
				return tx.EnterpriseResourceImage.Delete().Where(func(s *sql.Selector) { s.Where(sql.EQ(s.C("resource_id"), id)) }).Exec(ctx)
			},
			func(ctx context.Context) (int, error) {
				return tx.EnterpriseResourceParty.Delete().Where(partyent.ResourceIDEQ(id)).Exec(ctx)
			},
			func(ctx context.Context) (int, error) {
				return tx.EnterpriseResourceShippingText.Delete().Where(func(s *sql.Selector) { s.Where(sql.EQ(s.C("resource_id"), id)) }).Exec(ctx)
			},
		} {
			if _, err := deleteRows(ctx); err != nil {
				return err
			}
		}
		if err := tx.EnterpriseResource.DeleteOneID(id).Exec(ctx); err != nil {
			return err
		}
		if imageObjectKey != "" {
			if err := enqueueObjectStorageDeletion(ctx, tx, organizationID, imageObjectKey); err != nil {
				return err
			}
		}
		return writeAudit(ctx, tx.AuditLog, audit)
	})
}

func validateEnterpriseAddressRegions(ctx context.Context, tx *ent.Tx, address *biz.EnterpriseResourceAddress) error {
	if address.CountryCode != "CN" {
		if address.ProvinceCode != "" || address.CityCode != "" || address.DistrictCode != "" {
			return biz.ErrEnterpriseResourceInvalidArgument
		}
		return nil
	}
	valid, err := validDomesticAddressRegions(ctx, tx, address.ProvinceCode, address.CityCode, address.DistrictCode)
	if err != nil {
		return err
	}
	if !valid {
		return biz.ErrEnterpriseResourceInvalidArgument
	}
	return nil
}

func validDomesticAddressRegions(ctx context.Context, tx *ent.Tx, provinceCode, cityCode, districtCode string) (bool, error) {
	if provinceCode == "" && (cityCode != "" || districtCode != "") {
		return false, nil
	}
	codes := []string{provinceCode, cityCode, districtCode}
	parents := []string{"", provinceCode, cmp.Or(cityCode, provinceCode)}
	for i, code := range codes {
		if code == "" {
			continue
		}
		query := tx.AdministrativeRegion.Query().Where(regionent.CodeEQ(code), regionent.LevelEQ(i+1), regionent.EnabledEQ(true))
		if parents[i] != "" {
			query.Where(regionent.ParentCodeEQ(parents[i]))
		}
		exists, err := query.Exist(ctx)
		if err != nil || !exists {
			return false, err
		}
	}
	return true, nil
}

func createEnterpriseResourceDetail(ctx context.Context, tx *ent.Tx, id, organizationID, actorID uuid.UUID, input *biz.EnterpriseResource) error {
	switch input.ResourceType {
	case biz.EnterpriseResourceAddressType:
		v := input.Address
		_, err := tx.EnterpriseResourceAddress.Create().SetResourceID(id).SetNillableContactName(optionalString(v.ContactName)).SetNillableContactPhone(optionalString(v.ContactPhone)).SetCountryCode(v.CountryCode).SetNillableProvinceCode(optionalString(v.ProvinceCode)).SetNillableCityCode(optionalString(v.CityCode)).SetNillableDistrictCode(optionalString(v.DistrictCode)).SetAddressDetail(v.AddressDetail).SetNillableRemark(optionalString(v.Remark)).Save(ctx)
		return err
	case biz.EnterpriseResourceRemarkType:
		_, err := tx.EnterpriseResourceRemark.Create().SetResourceID(id).SetRemarkType(remarkent.RemarkType(input.Remark.RemarkType)).SetContent(input.Remark.Content).SetSearchKeywords(searchtext.Build(input.Remark.Content)).Save(ctx)
		return err
	case biz.EnterpriseResourceImageType:
		v := input.Image
		builder := tx.EnterpriseResourceImage.Create().SetResourceID(id).SetFileName(v.FileName).SetMimeType(v.MIMEType).SetFileSize(v.FileSize).SetObjectKey(v.ObjectKey).SetChecksum(v.Checksum).SetUploadedBy(actorID)
		if v.Width != nil {
			builder.SetWidth(*v.Width)
		}
		if v.Height != nil {
			builder.SetHeight(*v.Height)
		}
		_, err := builder.Save(ctx)
		return err
	default:
		v := input.Party
		_, err := tx.EnterpriseResourceParty.Create().SetResourceID(id).SetOrganizationID(organizationID).SetResourceType(partyent.ResourceType(input.ResourceType)).SetCompanyName(v.CompanyName).SetNillableBusinessCode(optionalString(v.BusinessCode)).SetNillableNormalizedBusinessCode(optionalString(strings.ToUpper(v.BusinessCode))).SetNillableAddress(optionalString(v.Address)).SetCountryCode(v.CountryCode).SetNillableContactName(optionalString(v.ContactName)).SetNillableContactPhone(optionalString(v.ContactPhone)).SetNillableEmail(optionalString(v.Email)).SetNillableTaxIdentifier(optionalString(v.TaxIdentifier)).SetNillableAeoCode(optionalString(v.AEOCode)).SetCustomDisplay(v.CustomDisplay).SetNillableDisplayContent(optionalString(v.DisplayContent)).SetNillableRemark(optionalString(v.Remark)).Save(ctx)
		return err
	}
}

func updateEnterpriseResourceDetail(ctx context.Context, tx *ent.Tx, id, organizationID uuid.UUID, input *biz.EnterpriseResource) error {
	switch input.ResourceType {
	case biz.EnterpriseResourceAddressType:
		v := input.Address
		builder := tx.EnterpriseResourceAddress.Update().Where(addressent.ResourceIDEQ(id)).SetCountryCode(v.CountryCode).SetAddressDetail(v.AddressDetail).SetSearchKeywords(searchtext.Build(v.AddressDetail, v.ContactName))
		setOptionalString(builder.SetContactName, builder.ClearContactName, optionalString(v.ContactName))
		setOptionalString(builder.SetContactPhone, builder.ClearContactPhone, optionalString(v.ContactPhone))
		setOptionalString(builder.SetProvinceCode, builder.ClearProvinceCode, optionalString(v.ProvinceCode))
		setOptionalString(builder.SetCityCode, builder.ClearCityCode, optionalString(v.CityCode))
		setOptionalString(builder.SetDistrictCode, builder.ClearDistrictCode, optionalString(v.DistrictCode))
		setOptionalString(builder.SetRemark, builder.ClearRemark, optionalString(v.Remark))
		_, err := builder.Save(ctx)
		return err
	case biz.EnterpriseResourceRemarkType:
		_, err := tx.EnterpriseResourceRemark.Update().Where(remarkent.ResourceIDEQ(id)).SetRemarkType(remarkent.RemarkType(input.Remark.RemarkType)).SetContent(input.Remark.Content).SetSearchKeywords(searchtext.Build(input.Remark.Content)).Save(ctx)
		return err
	case biz.EnterpriseResourceImageType:
		return biz.ErrEnterpriseResourceInvalidArgument
	default:
		v := input.Party
		builder := tx.EnterpriseResourceParty.Update().Where(partyent.ResourceIDEQ(id)).SetCompanyName(v.CompanyName).SetCountryCode(v.CountryCode).SetCustomDisplay(v.CustomDisplay).SetSearchKeywords(searchtext.Build(v.CompanyName, v.Address, v.ContactName))
		setOptionalString(builder.SetBusinessCode, builder.ClearBusinessCode, optionalString(v.BusinessCode))
		setOptionalString(builder.SetNormalizedBusinessCode, builder.ClearNormalizedBusinessCode, optionalString(strings.ToUpper(v.BusinessCode)))
		setOptionalString(builder.SetAddress, builder.ClearAddress, optionalString(v.Address))
		setOptionalString(builder.SetContactName, builder.ClearContactName, optionalString(v.ContactName))
		setOptionalString(builder.SetContactPhone, builder.ClearContactPhone, optionalString(v.ContactPhone))
		setOptionalString(builder.SetEmail, builder.ClearEmail, optionalString(v.Email))
		setOptionalString(builder.SetTaxIdentifier, builder.ClearTaxIdentifier, optionalString(v.TaxIdentifier))
		setOptionalString(builder.SetAeoCode, builder.ClearAeoCode, optionalString(v.AEOCode))
		setOptionalString(builder.SetDisplayContent, builder.ClearDisplayContent, optionalString(v.DisplayContent))
		setOptionalString(builder.SetRemark, builder.ClearRemark, optionalString(v.Remark))
		_, err := builder.Save(ctx)
		return err
	}
}

func optionalString(value string) *string {
	if value == "" {
		return nil
	}
	return &value
}
