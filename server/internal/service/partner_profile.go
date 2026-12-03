package service

import (
	"context"

	v1 "github.com/roncin/roncin-go-admin/server/api/partner/v1"
	"github.com/roncin/roncin-go-admin/server/internal/access"
	"github.com/roncin/roncin-go-admin/server/internal/biz"

	"github.com/google/uuid"
)

func (s *PartnerService) GetPartner(ctx context.Context, request *v1.GetPartnerRequest) (*v1.GetPartnerResponse, error) {
	principal, principalErr := biz.RequirePrincipal(ctx)
	if principalErr != nil {
		return nil, principalErr
	}
	partnerID, err := uuid.Parse(request.GetId())
	if err != nil {
		return nil, biz.ErrPartnerNotFound
	}
	item, err := s.usecase.Get(ctx, principal.Organization.ID, partnerID)
	if err != nil {
		return nil, err
	}
	return ok(ctx, &v1.GetPartnerResponse{Data: partnerToAPI(item, principal.CanAccessOrganizationForPermission(access.PartnerSettlementRuleRead, item.OrganizationID, false))}), nil
}

func (s *PartnerService) ListPartners(ctx context.Context, request *v1.ListPartnersRequest) (*v1.ListPartnersResponse, error) {
	principal, principalErr := biz.RequirePrincipal(ctx)
	if principalErr != nil {
		return nil, principalErr
	}
	page, pageSize, err := listPageValues(request.GetPage(), request.GetPageSize(), biz.ErrPartnerInvalidArgument)
	if err != nil {
		return nil, err
	}
	options := biz.PartnerListOptions{
		Page:        page,
		PageSize:    pageSize,
		Keyword:     request.GetKeyword(),
		Role:        partnerRoleTypeFromAPI(request.GetRole()),
		RoleEnabled: request.RoleEnabled,
	}
	if request.Enabled != nil {
		enabled := request.GetEnabled()
		options.Enabled = &enabled
	}
	if request.IsCasual != nil {
		isCasual := request.GetIsCasual()
		options.IsCasual = &isCasual
	}
	if request.Blacklisted != nil {
		blacklisted := request.GetBlacklisted()
		options.Blacklisted = &blacklisted
	}
	organizationIDs, err := organizationIDsForPermission(principal, access.PartnerRead, false)
	if err != nil {
		return nil, err
	}
	result, err := s.usecase.List(ctx, organizationIDs, options)
	if err != nil {
		return nil, err
	}
	data := make([]*v1.Partner, 0, len(result.Items))
	for _, item := range result.Items {
		data = append(data, partnerToAPI(item, principal.CanAccessOrganizationForPermission(access.PartnerSettlementRuleRead, item.OrganizationID, false)))
	}
	return okList(ctx, &v1.ListPartnersResponse{
		Data:  data,
		Total: int32(result.Total), Page: int32(result.Page), PageSize: int32(result.PageSize),
	}), nil
}

func (s *PartnerService) ListPartnerAssignmentOptions(ctx context.Context, _ *v1.ListPartnerAssignmentOptionsRequest) (*v1.ListPartnerAssignmentOptionsResponse, error) {
	data, total, page, pageSize, err := s.listPartnerAssignmentOptions(ctx, biz.SelectorListOptions{Page: 1, PageSize: biz.MaxListPageSize})
	if err != nil {
		return nil, err
	}
	return okList(ctx, &v1.ListPartnerAssignmentOptionsResponse{Data: data, Total: total, Page: page, PageSize: pageSize}), nil
}

func (s *PartnerService) SearchPartnerAssignmentOptions(ctx context.Context, request *v1.SearchPartnerAssignmentOptionsRequest) (*v1.SearchPartnerAssignmentOptionsResponse, error) {
	page, pageSize, err := listPageValues(request.GetPage(), request.GetPageSize(), biz.ErrPartnerInvalidArgument)
	if err != nil {
		return nil, err
	}
	data, total, resultPage, resultPageSize, err := s.listPartnerAssignmentOptions(ctx, biz.SelectorListOptions{Keyword: request.GetKeyword(), Page: page, PageSize: pageSize})
	if err != nil {
		return nil, err
	}
	return okList(ctx, &v1.SearchPartnerAssignmentOptionsResponse{Data: data, Total: total, Page: resultPage, PageSize: resultPageSize}), nil
}

func (s *PartnerService) listPartnerAssignmentOptions(ctx context.Context, options biz.SelectorListOptions) ([]*v1.PartnerAssignmentOption, int32, int32, int32, error) {
	principal, principalErr := biz.RequirePrincipal(ctx)
	if principalErr != nil {
		return nil, 0, 0, 0, principalErr
	}
	result, err := s.usecase.ListAssignmentOptions(ctx, principal.Organization.ID, options)
	if err != nil {
		return nil, 0, 0, 0, err
	}
	data := make([]*v1.PartnerAssignmentOption, 0, len(result.Items))
	for _, item := range result.Items {
		data = append(data, &v1.PartnerAssignmentOption{
			UserId: item.UserID.String(), DisplayName: item.DisplayName, DepartmentNames: item.DepartmentNames,
		})
	}
	return data, int32(result.Total), int32(result.Page), int32(result.PageSize), nil
}

func (s *PartnerService) CreatePartner(ctx context.Context, request *v1.CreatePartnerRequest) (*v1.CreatePartnerResponse, error) {
	principal, principalErr := biz.RequirePrincipal(ctx)
	if principalErr != nil {
		return nil, principalErr
	}
	if err := biz.RequireOperatingCompany(ctx); err != nil {
		return nil, err
	}
	created, err := s.usecase.Create(ctx, principal.Organization.ID, principal.UserID, &biz.Partner{
		Code: request.GetCode(), LegalName: request.GetLegalName(),
		UnifiedSocialCreditCode: request.GetUnifiedSocialCreditCode(), RegisteredAddress: request.GetRegisteredAddress(),
		IsCasual: request.GetIsCasual(),
		Roles:    partnerRolesFromAPI(request.GetRoles()), Contacts: partnerContactsFromAPI(request.GetContacts()), Aliases: partnerAliasesFromAPI(request.GetAliases()),
		Profile: partnerProfileFromAPI(request.GetProfile()), Assignments: partnerAssignmentsFromAPI(request.GetAssignments()),
	}, partnerSettlementRuleWriteAccess(principal, principal.Organization.ID))
	if err != nil {
		return nil, err
	}
	return ok(ctx, &v1.CreatePartnerResponse{Data: partnerToAPI(created, principal.CanAccessOrganizationForPermission(access.PartnerSettlementRuleRead, created.OrganizationID, false))}), nil
}

func (s *PartnerService) UpdatePartner(ctx context.Context, request *v1.UpdatePartnerRequest) (*v1.UpdatePartnerResponse, error) {
	principal, principalErr := biz.RequirePrincipal(ctx)
	if principalErr != nil {
		return nil, principalErr
	}
	partnerID, err := uuid.Parse(request.GetId())
	if err != nil {
		return nil, biz.ErrPartnerNotFound
	}
	profile := request.GetProfile()
	address := profile.GetDomesticAddress()
	input := biz.PartnerUpdateInput{
		Partner: &biz.Partner{
			Code: request.GetCode(), LegalName: request.GetLegalName(), UnifiedSocialCreditCode: request.GetUnifiedSocialCreditCode(),
			RegisteredAddress: request.GetRegisteredAddress(), IsCasual: request.GetIsCasual(),
			Contacts: partnerContactsFromAPI(request.GetContacts()), Aliases: partnerAliasesFromAPI(request.GetAliases()),
			Assignments: partnerAssignmentsFromAPI(request.GetAssignments()),
		},
		WriteUSCC: request.UnifiedSocialCreditCode != nil, WriteRegisteredAddress: request.RegisteredAddress != nil,
		WriteIsCasual: request.IsCasual != nil,
	}
	if rule := partnerSettlementRuleFromAPI(request.GetCustomerSettlementRule()); rule != nil {
		input.Roles = []*biz.PartnerRole{{Type: biz.PartnerRoleCustomer, SettlementRule: rule}}
	}
	if profile != nil {
		input.WriteNameEN = profile.NameEn != nil
		input.WriteDomesticAddress = address != nil
		input.WriteCustomerTypes = profile.CustomerTypes != nil
		input.Profile = partnerProfileFromAPI(&v1.PartnerProfile{
			NameEn: profile.GetNameEn(), AddressEn: profile.GetAddressEn(),
			ProvinceCode: address.GetProvinceCode(), CityCode: address.GetCityCode(),
			DistrictCode: address.GetDistrictCode(), AddressDetail: address.GetAddressDetail(),
			DevelopmentMethod: profile.GetDevelopmentMethod(), CustomerTypes: profile.GetCustomerTypes().GetValues(),
			BusinessTypes: profile.GetBusinessTypes(), Remark: profile.GetRemark(),
		})
	}
	updated, err := s.usecase.Update(ctx, principal.Organization.ID, principal.UserID, partnerID, input, partnerSettlementRuleWriteAccess(principal, principal.Organization.ID))
	if err != nil {
		return nil, err
	}
	return ok(ctx, &v1.UpdatePartnerResponse{Data: partnerToAPI(updated, principal.CanAccessOrganizationForPermission(access.PartnerSettlementRuleRead, updated.OrganizationID, false))}), nil
}

func (s *PartnerService) SetPartnerEnabled(ctx context.Context, request *v1.SetPartnerEnabledRequest) (*v1.SetPartnerEnabledResponse, error) {
	principal, err := biz.RequirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	partnerID, err := uuid.Parse(request.GetPartnerId())
	if err != nil {
		return nil, biz.ErrPartnerNotFound
	}
	if request.Enabled == nil {
		return nil, biz.ErrPartnerInvalidArgument
	}
	updated, err := s.usecase.SetEnabled(ctx, principal.Organization.ID, principal.UserID, partnerID, request.GetEnabled())
	if err != nil {
		return nil, err
	}
	return ok(ctx, &v1.SetPartnerEnabledResponse{Data: partnerToAPI(updated, principal.CanAccessOrganizationForPermission(access.PartnerSettlementRuleRead, updated.OrganizationID, false))}), nil
}

func (s *PartnerService) UpdatePartnerRoles(ctx context.Context, request *v1.UpdatePartnerRolesRequest) (*v1.UpdatePartnerRolesResponse, error) {
	principal, err := biz.RequirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	partnerID, err := uuid.Parse(request.GetPartnerId())
	if err != nil {
		return nil, biz.ErrPartnerNotFound
	}
	roleTypes := make([]biz.PartnerRoleType, 0, len(request.GetRoleTypes()))
	for _, roleType := range request.GetRoleTypes() {
		roleTypes = append(roleTypes, partnerRoleTypeFromAPI(roleType))
	}
	updated, err := s.usecase.UpdateRoles(ctx, principal.Organization.ID, principal.UserID, partnerID, roleTypes)
	if err != nil {
		return nil, err
	}
	return ok(ctx, &v1.UpdatePartnerRolesResponse{Data: partnerToAPI(updated, principal.CanAccessOrganizationForPermission(access.PartnerSettlementRuleRead, updated.OrganizationID, false))}), nil
}

func (s *PartnerService) SetPartnerRoleBlacklist(ctx context.Context, request *v1.SetPartnerRoleBlacklistRequest) (*v1.SetPartnerRoleBlacklistResponse, error) {
	principal, principalErr := biz.RequirePrincipal(ctx)
	if principalErr != nil {
		return nil, principalErr
	}
	partnerID, err := uuid.Parse(request.GetId())
	if err != nil {
		return nil, biz.ErrPartnerNotFound
	}
	updated, err := s.usecase.SetPartnerRoleBlacklist(ctx, principal.Organization.ID, principal.UserID, partnerID, partnerRoleTypeFromAPI(request.GetRoleType()), request.GetBlacklisted(), request.GetReason())
	if err != nil {
		return nil, err
	}
	return ok(ctx, &v1.SetPartnerRoleBlacklistResponse{Data: partnerToAPI(updated, principal.CanAccessOrganizationForPermission(access.PartnerSettlementRuleRead, updated.OrganizationID, false))}), nil
}

func (s *PartnerService) ImportPartners(ctx context.Context, request *v1.ImportPartnersRequest) (*v1.ImportPartnersResponse, error) {
	principal, principalErr := biz.RequirePrincipal(ctx)
	if principalErr != nil {
		return nil, principalErr
	}
	if err := biz.RequireOperatingCompany(ctx); err != nil {
		return nil, err
	}
	mode := partnerImportModeFromAPI(request.GetMode())
	if mode == biz.PartnerImportUpsert && !principal.CanAccessOrganizationForPermission(access.PartnerUpdate, principal.Organization.ID, true) {
		return nil, biz.ErrPermissionDenied
	}
	defaultRole := partnerRoleTypeFromAPI(request.GetDefaultRole())
	if request.GetDefaultRole() != v1.PartnerRoleType_PARTNER_ROLE_TYPE_UNSPECIFIED && !defaultRole.Valid() {
		return nil, biz.ErrPartnerInvalidRole
	}
	items := make([]*biz.Partner, 0, len(request.GetItems()))
	for _, item := range request.GetItems() {
		if item == nil {
			return nil, biz.ErrPartnerImportInvalidArgument
		}
		items = append(items, &biz.Partner{
			Code: item.GetCode(), LegalName: item.GetLegalName(),
			UnifiedSocialCreditCode: item.GetUnifiedSocialCreditCode(), RegisteredAddress: item.GetRegisteredAddress(),
			Roles: partnerRolesFromAPI(item.GetRoles()), Contacts: partnerContactsFromAPI(item.GetContacts()), Aliases: partnerAliasesFromAPI(item.GetAliases()),
			Profile: partnerProfileFromAPI(item.GetProfile()), Assignments: partnerAssignmentsFromAPI(item.GetAssignments()),
		})
	}
	result, err := s.usecase.Import(ctx, principal.Organization.ID, principal.UserID, biz.PartnerImportInput{
		Source: request.GetSource(), Mode: mode, DefaultRole: defaultRole, Items: items,
	}, partnerSettlementRuleWriteAccess(principal, principal.Organization.ID))
	if err != nil {
		return nil, err
	}
	return ok(ctx, &v1.ImportPartnersResponse{CreatedCount: int32(result.CreatedCount), UpdatedCount: int32(result.UpdatedCount)}), nil
}

func (s *PartnerService) ExportPartners(ctx context.Context, request *v1.ExportPartnersRequest) (*v1.ExportPartnersResponse, error) {
	principal, principalErr := biz.RequirePrincipal(ctx)
	if principalErr != nil {
		return nil, principalErr
	}
	options := biz.PartnerListOptions{Page: 1, PageSize: biz.MaxListPageSize, Keyword: request.GetKeyword(), Role: partnerRoleTypeFromAPI(request.GetRole()), IsCasual: request.IsCasual}
	if request.Enabled != nil {
		enabled := request.GetEnabled()
		options.Enabled = &enabled
	}
	if request.Blacklisted != nil {
		blacklisted := request.GetBlacklisted()
		options.Blacklisted = &blacklisted
	}
	organizationIDs, err := organizationIDsForPermission(principal, access.PartnerExport, false)
	if err != nil {
		return nil, err
	}
	items := make([]*biz.Partner, 0)
	for {
		result, err := s.usecase.List(ctx, organizationIDs, options)
		if err != nil {
			return nil, err
		}
		items = append(items, result.Items...)
		if len(result.Items) == 0 || len(items) >= result.Total {
			break
		}
		options.Page++
	}
	fileName, content, err := buildPartnerExportWorkbook(request.GetViewTitle(), items)
	if err != nil {
		return nil, err
	}
	return ok(ctx, &v1.ExportPartnersResponse{
		FileName: fileName, ContentType: partnerExcelContentType, Content: content, ExportedCount: int32(len(items)),
	}), nil
}

func (s *PartnerService) ListPartnerAuditLogs(ctx context.Context, request *v1.ListPartnerAuditLogsRequest) (*v1.ListPartnerAuditLogsResponse, error) {
	principal, principalErr := biz.RequirePrincipal(ctx)
	if principalErr != nil {
		return nil, principalErr
	}
	partnerID, err := uuid.Parse(request.GetPartnerId())
	if err != nil {
		return nil, biz.ErrPartnerInvalidArgument
	}
	page, pageSize, err := listPageValues(request.GetPage(), request.GetPageSize(), biz.ErrPartnerInvalidArgument)
	if err != nil {
		return nil, err
	}
	list, err := s.usecase.ListAuditLogs(ctx, principal.Organization.ID, partnerID, page, pageSize)
	if err != nil {
		return nil, err
	}
	data := make([]*v1.PartnerAuditLog, 0, len(list.Items))
	for _, item := range list.Items {
		data = append(data, partnerAuditLogToAPI(item))
	}
	return okList(ctx, &v1.ListPartnerAuditLogsResponse{
		Data:  data,
		Total: int32(list.Total), Page: int32(list.Page), PageSize: int32(list.PageSize),
	}), nil
}

func partnerSettlementRuleWriteAccess(principal *biz.Principal, organizationID uuid.UUID) biz.PartnerSettlementRuleWriteAccess {
	return biz.PartnerSettlementRuleWriteAccess{
		Create: principal.CanAccessOrganizationForPermission(access.PartnerSettlementRuleCreate, organizationID, true),
		Update: principal.CanAccessOrganizationForPermission(access.PartnerSettlementRuleUpdate, organizationID, true),
	}
}
