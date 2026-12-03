package data

import (
	"context"

	"entgo.io/ent/dialect/sql"
	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	regionent "github.com/roncin/roncin-go-admin/server/internal/data/ent/administrativeregion"
	resourceent "github.com/roncin/roncin-go-admin/server/internal/data/ent/enterpriseresource"
	addressent "github.com/roncin/roncin-go-admin/server/internal/data/ent/enterpriseresourceaddress"
	addresstypeent "github.com/roncin/roncin-go-admin/server/internal/data/ent/enterpriseresourceaddresstype"
	assigneeent "github.com/roncin/roncin-go-admin/server/internal/data/ent/enterpriseresourceassignee"
	imageent "github.com/roncin/roncin-go-admin/server/internal/data/ent/enterpriseresourceimage"
	partnerlinkent "github.com/roncin/roncin-go-admin/server/internal/data/ent/enterpriseresourcepartner"
	partyent "github.com/roncin/roncin-go-admin/server/internal/data/ent/enterpriseresourceparty"
	remarkent "github.com/roncin/roncin-go-admin/server/internal/data/ent/enterpriseresourceremark"
	partnerent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partner"
)

type enterpriseResourceRepo struct{ data *Data }

func NewEnterpriseResourceRepo(data *Data) biz.EnterpriseResourceRepo {
	return &enterpriseResourceRepo{data: data}
}

func enterpriseResourceQuery(client *ent.Client, organizationID uuid.UUID) *ent.EnterpriseResourceQuery {
	return client.EnterpriseResource.Query().
		Where(resourceent.OrganizationIDEQ(organizationID)).
		WithAddress().WithRemark().WithImage().WithParty().
		WithPartnerLinks(func(links *ent.EnterpriseResourcePartnerQuery) {
			links.WithPartner(func(partners *ent.PartnerQuery) {
				partners.Where(partnerent.OrganizationIDEQ(organizationID)).
					Select(partnerent.FieldID, partnerent.FieldCode, partnerent.FieldLegalName)
			})
		}).
		WithAssignees().WithAddressTypes()
}

func (r *enterpriseResourceRepo) ImageUsage(ctx context.Context, organizationID uuid.UUID) (int64, error) {
	var result []struct {
		Total *int64 `json:"total"`
	}
	client, err := r.data.client(ctx)
	if err != nil {
		return 0, err
	}
	err = client.EnterpriseResourceImage.Query().
		Where(imageent.HasResourceWith(resourceent.OrganizationIDEQ(organizationID))).
		Aggregate(ent.As(ent.Sum(imageent.FieldFileSize), "total")).
		Scan(ctx, &result)
	if err != nil {
		return 0, err
	}
	if len(result) == 0 || result[0].Total == nil {
		return 0, nil
	}
	return *result[0].Total, nil
}

func (r *enterpriseResourceRepo) List(ctx context.Context, organizationID uuid.UUID, options biz.EnterpriseResourceListOptions) ([]*biz.EnterpriseResource, int64, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, 0, err
	}
	query := enterpriseResourceQuery(client, organizationID).
		Where(resourceent.ResourceTypeEQ(resourceent.ResourceType(options.ResourceType)))
	if options.PartnerID != nil {
		query.Where(resourceent.HasPartnerLinksWith(partnerlinkent.PartnerIDEQ(*options.PartnerID)))
	}
	if options.Linked != nil {
		if *options.Linked {
			query.Where(resourceent.HasPartnerLinks())
		} else {
			query.Where(resourceent.Not(resourceent.HasPartnerLinks()))
		}
	}
	if options.Enabled != nil {
		query.Where(resourceent.EnabledEQ(*options.Enabled))
	}
	if options.AddressType != nil {
		query.Where(resourceent.HasAddressTypesWith(addresstypeent.AddressTypeEQ(addresstypeent.AddressType(*options.AddressType))))
	}
	if options.AssigneeID != nil {
		query.Where(resourceent.HasAssigneesWith(assigneeent.UserIDEQ(*options.AssigneeID)))
	}
	if options.Keyword != "" {
		keyword := options.Keyword
		query.Where(resourceent.Or(
			resourceent.ShortNameContainsFold(keyword), resourceent.SearchKeywordsContainsFold(keyword),
			resourceent.HasAddressWith(addressent.Or(addressent.AddressDetailContainsFold(keyword), addressent.SearchKeywordsContainsFold(keyword), addressent.ContactNameContainsFold(keyword), addressent.ContactPhoneContainsFold(keyword))),
			resourceent.HasRemarkWith(remarkent.Or(remarkent.ContentContainsFold(keyword), remarkent.SearchKeywordsContainsFold(keyword))),
			resourceent.HasPartyWith(partyent.Or(partyent.CompanyNameContainsFold(keyword), partyent.SearchKeywordsContainsFold(keyword), partyent.BusinessCodeContainsFold(keyword), partyent.AddressContainsFold(keyword), partyent.ContactNameContainsFold(keyword))),
		))
	}
	total, err := query.Clone().Count(ctx)
	if err != nil {
		return nil, 0, err
	}
	order := sql.OrderAsc()
	if options.SortDesc {
		order = sql.OrderDesc()
	}
	orders := []resourceent.OrderOption{resourceent.BySortOrder(), resourceent.ByUpdatedAt(sql.OrderDesc())}
	switch options.SortBy {
	case "short_name":
		orders = []resourceent.OrderOption{resourceent.ByShortName(order), resourceent.ByID()}
	case "updated_at":
		orders = []resourceent.OrderOption{resourceent.ByUpdatedAt(order), resourceent.ByID()}
	case "sort_order":
		orders = []resourceent.OrderOption{resourceent.BySortOrder(order), resourceent.ByID()}
	}
	items, err := query.Order(orders...).Offset((options.Page - 1) * options.PageSize).Limit(options.PageSize).All(ctx)
	if err != nil {
		return nil, 0, err
	}
	result := make([]*biz.EnterpriseResource, 0, len(items))
	for _, item := range items {
		result = append(result, enterpriseResourceToBiz(item))
	}
	if err := fillEnterpriseResourceRegionNames(ctx, client, result); err != nil {
		return nil, 0, err
	}
	return result, int64(total), nil
}

func (r *enterpriseResourceRepo) Get(ctx context.Context, organizationID, id uuid.UUID) (*biz.EnterpriseResource, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	item, err := enterpriseResourceQuery(client, organizationID).Where(resourceent.IDEQ(id)).Only(ctx)
	if err != nil {
		return nil, mapEntError(err, biz.ErrEnterpriseResourceNotFound, nil)
	}
	result := enterpriseResourceToBiz(item)
	if err := fillEnterpriseResourceRegionNames(ctx, client, []*biz.EnterpriseResource{result}); err != nil {
		return nil, err
	}
	return result, nil
}

func fillEnterpriseResourceRegionNames(ctx context.Context, client *ent.Client, resources []*biz.EnterpriseResource) error {
	var addresses []*biz.EnterpriseResourceAddress
	var codes []string
	names := make(map[string]string)
	for _, resource := range resources {
		if address := resource.Address; address != nil {
			addresses = append(addresses, address)
			for _, code := range []string{address.ProvinceCode, address.CityCode, address.DistrictCode} {
				if _, seen := names[code]; code != "" && !seen {
					codes = append(codes, code)
					names[code] = ""
				}
			}
		}
	}
	if len(codes) == 0 {
		return nil
	}
	regions, err := client.AdministrativeRegion.Query().Where(regionent.CodeIn(codes...)).
		Select(regionent.FieldCode, regionent.FieldName).All(ctx)
	if err != nil {
		return err
	}
	for _, region := range regions {
		names[region.Code] = region.Name
	}
	for _, address := range addresses {
		address.ProvinceName = names[address.ProvinceCode]
		address.CityName = names[address.CityCode]
		address.DistrictName = names[address.DistrictCode]
	}
	return nil
}

func enterpriseResourceToBiz(item *ent.EnterpriseResource) *biz.EnterpriseResource {
	result := &biz.EnterpriseResource{ID: item.ID, OrganizationID: item.OrganizationID, ResourceType: biz.EnterpriseResourceType(item.ResourceType), ShortName: item.ShortName, Enabled: item.Enabled, SortOrder: item.SortOrder, CreatedBy: item.CreatedBy, UpdatedBy: item.UpdatedBy, CreatedAt: item.CreatedAt, UpdatedAt: item.UpdatedAt}
	for _, link := range item.Edges.PartnerLinks {
		result.PartnerIDs = append(result.PartnerIDs, link.PartnerID)
		if partner := link.Edges.Partner; partner != nil {
			result.Partners = append(result.Partners, &biz.EnterpriseResourcePartnerOption{
				ID: partner.ID, Code: partnerCodeValue(partner.Code), Name: partner.LegalName,
			})
		}
	}
	for _, link := range item.Edges.Assignees {
		result.AssigneeIDs = append(result.AssigneeIDs, link.UserID)
	}
	for _, link := range item.Edges.AddressTypes {
		result.AddressTypes = append(result.AddressTypes, biz.EnterpriseAddressType(link.AddressType))
	}
	if v := item.Edges.Address; v != nil {
		result.Address = &biz.EnterpriseResourceAddress{ContactName: stringValue(v.ContactName), ContactPhone: stringValue(v.ContactPhone), CountryCode: v.CountryCode, ProvinceCode: stringValue(v.ProvinceCode), CityCode: stringValue(v.CityCode), DistrictCode: stringValue(v.DistrictCode), AddressDetail: v.AddressDetail, Remark: stringValue(v.Remark)}
	}
	if v := item.Edges.Remark; v != nil {
		result.Remark = &biz.EnterpriseResourceRemark{RemarkType: biz.EnterpriseRemarkType(v.RemarkType), Content: v.Content}
	}
	if v := item.Edges.Party; v != nil {
		result.Party = &biz.EnterpriseResourceParty{CompanyName: v.CompanyName, BusinessCode: stringValue(v.BusinessCode), Address: stringValue(v.Address), CountryCode: v.CountryCode, ContactName: stringValue(v.ContactName), ContactPhone: stringValue(v.ContactPhone), Email: stringValue(v.Email), TaxIdentifier: stringValue(v.TaxIdentifier), AEOCode: stringValue(v.AeoCode), CustomDisplay: v.CustomDisplay, DisplayContent: stringValue(v.DisplayContent), Remark: stringValue(v.Remark)}
	}
	if v := item.Edges.Image; v != nil {
		result.Image = &biz.EnterpriseResourceImage{FileName: v.FileName, MIMEType: v.MimeType, FileSize: v.FileSize, ObjectKey: v.ObjectKey, Checksum: v.Checksum, Width: v.Width, Height: v.Height}
	}
	return result
}
