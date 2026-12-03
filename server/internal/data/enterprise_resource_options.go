package data

import (
	"context"

	"entgo.io/ent/dialect/sql"
	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	regionent "github.com/roncin/roncin-go-admin/server/internal/data/ent/administrativeregion"
	membershipent "github.com/roncin/roncin-go-admin/server/internal/data/ent/membership"
	partnerent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partner"
	partneraliasent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partneralias"
	partnercontactent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partnercontact"
	userent "github.com/roncin/roncin-go-admin/server/internal/data/ent/user"
)

func (r *enterpriseResourceRepo) SearchPartnerOptions(ctx context.Context, organizationID uuid.UUID, keyword string, page, pageSize int) ([]*biz.EnterpriseResourcePartnerOption, int64, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, 0, err
	}
	query := client.Partner.Query().Where(partnerent.OrganizationIDEQ(organizationID), partnerent.EnabledEQ(true))
	if keyword != "" {
		query.Where(partnerent.Or(
			partnerent.CodeContainsFold(keyword), partnerent.LegalNameContainsFold(keyword), partnerent.SearchKeywordsContainsFold(keyword),
			partnerent.HasAliasesWith(partneraliasent.Or(partneraliasent.AliasNameContainsFold(keyword), partneraliasent.SearchKeywordsContainsFold(keyword))),
			partnerent.HasContactsWith(partnercontactent.Or(partnercontactent.NameContainsFold(keyword), partnercontactent.SearchKeywordsContainsFold(keyword), partnercontactent.PhoneContainsFold(keyword), partnercontactent.EmailContainsFold(keyword))),
		))
	}
	total, err := query.Clone().Count(ctx)
	if err != nil {
		return nil, 0, err
	}
	items, err := query.Order(partnerent.ByLegalName(), partnerent.ByID()).Offset((page - 1) * pageSize).Limit(pageSize).All(ctx)
	if err != nil {
		return nil, 0, err
	}
	result := make([]*biz.EnterpriseResourcePartnerOption, 0, len(items))
	for _, item := range items {
		result = append(result, &biz.EnterpriseResourcePartnerOption{ID: item.ID, Code: partnerCodeValue(item.Code), Name: item.LegalName})
	}
	return result, int64(total), nil
}

func (r *enterpriseResourceRepo) SearchCountryOptions(ctx context.Context, keyword string, page, pageSize int) ([]*biz.EnterpriseResourceCountryOption, int64, error) {
	enabled := true
	catalog := masterDataRepo{data: r.data}
	items, err := catalog.List(ctx, uuid.Nil, biz.MasterDataListOptions{
		Kind: biz.MasterDataKindCountry, Keyword: keyword, Page: page, PageSize: pageSize, Enabled: &enabled,
	})
	if err != nil {
		return nil, 0, err
	}
	result := make([]*biz.EnterpriseResourceCountryOption, 0, len(items.Items))
	for _, item := range items.Items {
		result = append(result, &biz.EnterpriseResourceCountryOption{Code: item.Code, Name: item.Name, NameEN: stringValue(item.NameEN)})
	}
	return result, int64(items.Total), nil
}

func (r *enterpriseResourceRepo) GetPartnerPrefill(ctx context.Context, organizationID, partnerID uuid.UUID) (*biz.EnterpriseResourcePartnerPrefill, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	item, err := client.Partner.Query().
		Where(partnerent.OrganizationIDEQ(organizationID), partnerent.IDEQ(partnerID)).
		WithProfile().
		WithContacts(func(contacts *ent.PartnerContactQuery) {
			contacts.Order(partnercontactent.ByIsPrimary(sql.OrderDesc()), partnercontactent.ByName(), partnercontactent.ByID()).Limit(1)
		}).Only(ctx)
	if err != nil {
		return nil, mapEntError(err, biz.ErrEnterpriseResourceNotFound, nil)
	}
	result := &biz.EnterpriseResourcePartnerPrefill{
		PartnerID: item.ID, Code: partnerCodeValue(item.Code), LegalName: item.LegalName,
		UnifiedSocialCreditCode: stringValue(item.UnifiedSocialCreditCode), RegisteredAddress: item.RegisteredAddress,
	}
	if profile := item.Edges.Profile; profile != nil {
		result.NameEN = profile.NameEn
		result.CountryCode = profile.CountryCode
		result.ProvinceCode = profile.ProvinceCode
		result.CityCode = profile.CityCode
		result.DistrictCode = profile.DistrictCode
		result.AddressDetail = profile.AddressDetail
		result.AddressEN = profile.AddressEn
	}
	if contacts := item.Edges.Contacts; len(contacts) > 0 {
		result.ContactName = contacts[0].Name
		result.ContactPhone = contacts[0].Phone
		result.Email = contacts[0].Email
	}
	return result, nil
}

func (r *enterpriseResourceRepo) SearchAssigneeOptions(ctx context.Context, organizationID uuid.UUID, keyword string, page, pageSize int) ([]*biz.EnterpriseResourceAssigneeOption, int64, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, 0, err
	}
	query := client.Membership.Query().Where(
		membershipent.OrganizationIDEQ(organizationID), membershipent.EnabledEQ(true), membershipent.HasUserWith(userent.EnabledEQ(true)),
	)
	if keyword != "" {
		query.Where(membershipent.HasUserWith(userent.Or(userent.UsernameContainsFold(keyword), userent.DisplayNameContainsFold(keyword), userent.SearchKeywordsContainsFold(keyword))))
	}
	total, err := query.Clone().Count(ctx)
	if err != nil {
		return nil, 0, err
	}
	items, err := query.WithUser().Order(membershipent.ByUserField(userent.FieldDisplayName), membershipent.ByID()).Offset((page - 1) * pageSize).Limit(pageSize).All(ctx)
	if err != nil {
		return nil, 0, err
	}
	result := make([]*biz.EnterpriseResourceAssigneeOption, 0, len(items))
	for _, item := range items {
		if item.Edges.User != nil {
			result = append(result, &biz.EnterpriseResourceAssigneeOption{ID: item.UserID, Username: item.Edges.User.Username, DisplayName: item.Edges.User.DisplayName})
		}
	}
	return result, int64(total), nil
}

func (r *enterpriseResourceRepo) ListRegionOptions(ctx context.Context, level int, parentCode *string, page, pageSize int) ([]*biz.EnterpriseResourceRegionOption, int64, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, 0, err
	}
	query := client.AdministrativeRegion.Query().Where(regionent.LevelEQ(level), regionent.EnabledEQ(true))
	if parentCode != nil {
		query.Where(regionent.ParentCodeEQ(*parentCode))
	}
	total, err := query.Clone().Count(ctx)
	if err != nil {
		return nil, 0, err
	}
	items, err := query.Order(regionent.ByCode()).Offset((page - 1) * pageSize).Limit(pageSize).All(ctx)
	if err != nil {
		return nil, 0, err
	}
	result := make([]*biz.EnterpriseResourceRegionOption, 0, len(items))
	for _, item := range items {
		result = append(result, &biz.EnterpriseResourceRegionOption{Code: item.Code, Name: item.Name, Level: item.Level, ParentCode: stringValue(item.ParentCode)})
	}
	return result, int64(total), nil
}
