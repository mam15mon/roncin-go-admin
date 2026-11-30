package data

import (
	"context"
	"slices"
	"strconv"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	administrativeregionent "github.com/roncin/roncin-go-admin/server/internal/data/ent/administrativeregion"
	auditlogent "github.com/roncin/roncin-go-admin/server/internal/data/ent/auditlog"
	membershipent "github.com/roncin/roncin-go-admin/server/internal/data/ent/membership"
	partnerent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partner"
	partneraliasent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partneralias"
	partnerassignmentent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partnerassignment"
	partnercontactent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partnercontact"
	partnerprofileent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partnerprofile"
	partnerroleent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partnerrole"
	partnersettlementruleent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partnersettlementrule"
	entpredicate "github.com/roncin/roncin-go-admin/server/internal/data/ent/predicate"
	userent "github.com/roncin/roncin-go-admin/server/internal/data/ent/user"

	entsql "entgo.io/ent/dialect/sql"
	"github.com/google/uuid"
)

type partnerRepo struct{ data *Data }

func NewPartnerRepo(data *Data) biz.PartnerRepo { return &partnerRepo{data: data} }

func (r *partnerRepo) Get(ctx context.Context, organizationID, id uuid.UUID) (*biz.Partner, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	item, err := withPartnerEdges(client.Partner.Query().Where(partnerent.IDEQ(id), partnerent.OrganizationIDEQ(organizationID))).Only(ctx)
	if err != nil {
		return nil, mapEntError(err, biz.ErrPartnerNotFound, nil)
	}
	result := partnerToBiz(item)
	if err := r.enrichBlacklistedOperatorNames(ctx, []*biz.Partner{result}); err != nil {
		return nil, err
	}
	return result, nil
}

func (r *partnerRepo) FindAuthorized(ctx context.Context, id uuid.UUID, organizationIDs []uuid.UUID) (*biz.Partner, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	item, err := withPartnerEdges(client.Partner.Query().Where(partnerent.IDEQ(id), partnerOrganizationScopePredicate(organizationIDs))).Only(ctx)
	if err != nil {
		return nil, mapEntError(err, biz.ErrPartnerNotFound, nil)
	}
	return partnerToBiz(item), nil
}

func (r *partnerRepo) List(ctx context.Context, organizationIDs []uuid.UUID, options biz.PartnerListOptions) (*biz.PartnerList, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	query := client.Partner.Query().Where(partnerOrganizationScopePredicate(organizationIDs))
	if options.Keyword != "" {
		query.Where(partnerent.Or(
			partnerent.CodeContainsFold(options.Keyword),
			partnerent.LegalNameContainsFold(options.Keyword),
			partnerent.SearchKeywordsContainsFold(options.Keyword),
			partnerent.UnifiedSocialCreditCodeContainsFold(options.Keyword),
			partnerent.HasAliasesWith(partneraliasent.Or(
				partneraliasent.AliasNameContainsFold(options.Keyword),
				partneraliasent.SearchKeywordsContainsFold(options.Keyword),
			)),
			partnerent.HasContactsWith(partnercontactent.Or(
				partnercontactent.NameContainsFold(options.Keyword), partnercontactent.SearchKeywordsContainsFold(options.Keyword),
				partnercontactent.PhoneContainsFold(options.Keyword),
				partnercontactent.EmailContainsFold(options.Keyword),
			)),
		))
	}
	rolePredicates := []entpredicate.PartnerRole{
		partnerroleent.RoleTypeEQ(partnerroleent.RoleType(options.Role)),
	}
	if options.Blacklisted != nil {
		// 管理页按黑名单状态互斥分组，角色停用不改变分组。
		rolePredicates = append(rolePredicates, partnerroleent.BlacklistedEQ(*options.Blacklisted))
	}
	if options.RoleEnabled != nil {
		rolePredicates = append(rolePredicates, partnerroleent.EnabledEQ(*options.RoleEnabled))
	} else if options.Blacklisted == nil {
		// 业务选择器未指定黑名单条件时，仍只提供启用角色。
		rolePredicates = append(rolePredicates, partnerroleent.EnabledEQ(true))
	}
	if options.Role != "" {
		query.Where(partnerent.HasRolesWith(rolePredicates...))
	}
	if options.Blacklisted != nil && options.Role == "" {
		// 无角色类型时的兜底语义：任一角色命中黑名单状态即返回。
		query.Where(partnerent.HasRolesWith(partnerroleent.BlacklistedEQ(*options.Blacklisted)))
	}
	if options.Enabled != nil {
		query.Where(partnerent.EnabledEQ(*options.Enabled))
	}
	if options.IsCasual != nil {
		query.Where(partnerent.IsCasualEQ(*options.IsCasual))
	}
	result, err := paginate(ctx, query.Count, func(ctx context.Context, offset, limit int) ([]*ent.Partner, error) {
		return withPartnerEdges(query).Order(partnerent.ByLegalName()).Offset(offset).Limit(limit).All(ctx)
	}, options.Page, options.PageSize, infalliblePageConverter(partnerToBiz))
	if err != nil {
		return nil, err
	}
	if err := r.enrichBlacklistedOperatorNames(ctx, result.Items); err != nil {
		return nil, err
	}
	return result, nil
}

// enrichBlacklistedOperatorNames 批量联查 users，回填各角色拉黑操作人的显示
// 姓名；范式与 ListAuditLogs 的 displayNames 联查一致（去重收集用户 ID 后
// 一次批量查询再回填）。
func (r *partnerRepo) enrichBlacklistedOperatorNames(ctx context.Context, partners []*biz.Partner) error {
	userIDs := make([]uuid.UUID, 0, len(partners))
	seenUserIDs := make(map[uuid.UUID]struct{}, len(partners))
	for _, partner := range partners {
		for _, role := range partner.Roles {
			if role.BlacklistedBy != nil {
				if _, exists := seenUserIDs[*role.BlacklistedBy]; !exists {
					seenUserIDs[*role.BlacklistedBy] = struct{}{}
					userIDs = append(userIDs, *role.BlacklistedBy)
				}
			}
		}
	}
	if len(userIDs) == 0 {
		return nil
	}
	client, err := r.data.client(ctx)
	if err != nil {
		return err
	}
	users, err := client.User.Query().Where(userent.IDIn(userIDs...)).All(ctx)
	if err != nil {
		return err
	}
	displayNames := make(map[uuid.UUID]string, len(users))
	for _, user := range users {
		displayNames[user.ID] = user.DisplayName
	}
	for _, partner := range partners {
		for _, role := range partner.Roles {
			if role.BlacklistedBy != nil {
				role.BlacklistedByName = displayNames[*role.BlacklistedBy]
			}
		}
	}
	return nil
}

func partnerOrganizationScopePredicate(organizationIDs []uuid.UUID) entpredicate.Partner {
	return partnerent.OrganizationIDIn(organizationIDs...)
}

func (r *partnerRepo) ListAssignmentOptions(ctx context.Context, organizationID uuid.UUID, options biz.SelectorListOptions) (*biz.PagedList[*biz.PartnerAssignmentOption], error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	query, err := companyPersonnelQuery(ctx, client, organizationID, options.Keyword)
	if err != nil {
		return nil, err
	}
	return paginate(ctx, query.Count, func(ctx context.Context, offset, limit int) ([]*ent.User, error) {
		return query.Order(userent.ByDisplayName(), userent.ByID()).Offset(offset).Limit(limit).All(ctx)
	}, options.Page, options.PageSize, infalliblePageConverter(func(item *ent.User) *biz.PartnerAssignmentOption {
		return &biz.PartnerAssignmentOption{UserID: item.ID, DisplayName: item.DisplayName, DepartmentNames: personnelDepartmentNames(item)}
	}))
}

func (r *partnerRepo) ListAuditLogs(ctx context.Context, organizationID, partnerID uuid.UUID, page, pageSize int) (*biz.PartnerAuditLogList, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	partnerExists, err := client.Partner.Query().Where(partnerent.IDEQ(partnerID), partnerent.OrganizationIDEQ(organizationID)).Exist(ctx)
	if err != nil {
		return nil, err
	}
	if !partnerExists {
		return nil, biz.ErrPartnerNotFound
	}
	query := client.AuditLog.Query().Where(
		auditlogent.OrganizationIDEQ(organizationID),
		auditlogent.ResourceTypeEQ("partner"),
		auditlogent.ResourceIDEQ(partnerID.String()),
	)
	total, err := query.Count(ctx)
	if err != nil {
		return nil, err
	}
	items, err := query.Order(auditlogent.ByCreatedAt(entsql.OrderDesc())).Offset((page - 1) * pageSize).Limit(pageSize).All(ctx)
	if err != nil {
		return nil, err
	}
	userIDs := make([]uuid.UUID, 0, len(items))
	seenUserIDs := make(map[uuid.UUID]struct{}, len(items))
	for _, item := range items {
		if item.UserID != nil {
			if _, exists := seenUserIDs[*item.UserID]; !exists {
				seenUserIDs[*item.UserID] = struct{}{}
				userIDs = append(userIDs, *item.UserID)
			}
		}
	}
	displayNames := make(map[uuid.UUID]string, len(userIDs))
	if len(userIDs) > 0 {
		users, err := client.User.Query().Where(userent.IDIn(userIDs...)).All(ctx)
		if err != nil {
			return nil, err
		}
		for _, user := range users {
			displayNames[user.ID] = user.DisplayName
		}
	}
	result := make([]*biz.PartnerAuditLog, 0, len(items))
	for _, item := range items {
		log, err := auditLogToBiz(item)
		if err != nil {
			return nil, err
		}
		entry := &biz.PartnerAuditLog{Log: log}
		if item.UserID != nil {
			entry.UserDisplayName = displayNames[*item.UserID]
		}
		result = append(result, entry)
	}
	return &biz.PartnerAuditLogList{Items: result, Total: total, Page: page, PageSize: pageSize}, nil
}

func (r *partnerRepo) Create(ctx context.Context, organizationID uuid.UUID, input *biz.Partner, ruleAccess biz.PartnerSettlementRuleWriteAccess, audit *biz.AuditEvent) (*biz.Partner, error) {
	var created *ent.Partner
	err := r.data.WithTx(ctx, func(tx *ent.Tx) error {
		if companyErr := ensureOperatingCompany(ctx, tx, organizationID); companyErr != nil {
			return companyErr
		}
		create := tx.Partner.Create().
			SetOrganizationID(organizationID).
			SetLegalName(input.LegalName).
			SetNormalizedName(input.NormalizedName).
			SetRegisteredAddress(input.RegisteredAddress).
			SetEnabled(true).
			SetIsCasual(input.IsCasual)
		if input.Code != "" {
			create.SetCode(input.Code)
		}
		if input.UnifiedSocialCreditCode != "" {
			create.SetUnifiedSocialCreditCode(input.UnifiedSocialCreditCode)
		}
		var createErr error
		created, createErr = create.Save(ctx)
		if createErr != nil {
			return mapEntConstraints(createErr,
				entConstraintMapping{name: "partner_org_code_key", domainErr: biz.ErrPartnerCodeExists},
				entConstraintMapping{name: "partner_org_name_key", domainErr: biz.ErrPartnerNameExists},
				entConstraintMapping{name: "partner_org_uscc_key", domainErr: biz.ErrPartnerUSCCExists},
			)
		}
		if childErr := createPartnerChildren(ctx, tx, organizationID, created.ID, input, ruleAccess); childErr != nil {
			return childErr
		}
		audit.ResourceID = created.ID.String()
		audit.Details["partner.id"] = created.ID.String()
		return writeAudit(ctx, tx.AuditLog, audit)
	})
	if err != nil {
		return nil, err
	}
	return r.Get(ctx, organizationID, created.ID)
}

func (r *partnerRepo) Update(ctx context.Context, organizationID, id uuid.UUID, input biz.PartnerUpdateInput, ruleAccess biz.PartnerSettlementRuleWriteAccess, audit *biz.AuditEvent) (*biz.PartnerUpdateResult, error) {
	err := r.data.WithTx(ctx, func(tx *ent.Tx) error {
		existing, queryErr := tx.Partner.Query().
			Where(partnerent.IDEQ(id), partnerent.OrganizationIDEQ(organizationID)).
			WithProfile().
			ForUpdate().
			Only(ctx)
		if queryErr != nil {
			return mapEntError(queryErr, biz.ErrPartnerNotFound, nil)
		}
		update := existing.Update().
			SetLegalName(input.LegalName).
			SetNormalizedName(input.NormalizedName)
		if input.WriteRegisteredAddress {
			update.SetRegisteredAddress(input.RegisteredAddress)
		}
		if input.WriteIsCasual {
			update.SetIsCasual(input.IsCasual)
		}
		if input.Code == "" {
			update.ClearCode()
		} else {
			update.SetCode(input.Code)
		}
		if input.WriteUSCC {
			setOptionalString(update.SetUnifiedSocialCreditCode, update.ClearUnifiedSocialCreditCode, optionalString(input.UnifiedSocialCreditCode))
		}
		if _, updateErr := update.Save(ctx); updateErr != nil {
			return mapEntConstraints(updateErr,
				entConstraintMapping{name: "partner_org_code_key", domainErr: biz.ErrPartnerCodeExists},
				entConstraintMapping{name: "partner_org_name_key", domainErr: biz.ErrPartnerNameExists},
				entConstraintMapping{name: "partner_org_uscc_key", domainErr: biz.ErrPartnerUSCCExists},
			)
		}
		if err := savePartnerRoleSettlementRules(ctx, tx, organizationID, id, input.Roles, ruleAccess); err != nil {
			return err
		}
		if _, deleteErr := tx.PartnerContact.Delete().Where(partnercontactent.PartnerIDEQ(id)).Exec(ctx); deleteErr != nil {
			return deleteErr
		}
		if _, deleteErr := tx.PartnerAlias.Delete().Where(partneraliasent.PartnerIDEQ(id)).Exec(ctx); deleteErr != nil {
			return deleteErr
		}
		if createErr := createPartnerContacts(ctx, tx, id, input.Contacts); createErr != nil {
			return createErr
		}
		if createErr := createPartnerAliases(ctx, tx, id, input.Aliases); createErr != nil {
			return createErr
		}
		if input.Profile != nil {
			profile := *input.Profile
			if original := existing.Edges.Profile; original != nil {
				profile.Nature = original.Nature
				if !input.WriteNameEN {
					profile.NameEN = original.NameEn
				}
				if !input.WriteDomesticAddress {
					profile.ProvinceCode = original.ProvinceCode
					profile.CityCode = original.CityCode
					profile.DistrictCode = original.DistrictCode
					profile.AddressDetail = original.AddressDetail
				}
				if !input.WriteDomesticAddress || profile.ProvinceCode == "" {
					profile.CountryCode = original.CountryCode
				}
				if !input.WriteCustomerTypes {
					profile.CustomerTypes = partnerCustomerTypesToBiz(original.CustomerTypes)
				}
			}
			if err := replacePartnerProfile(ctx, tx, id, &profile); err != nil {
				return err
			}
		}
		if replaceErr := replacePartnerAssignments(ctx, tx, organizationID, id, input.Assignments); replaceErr != nil {
			return replaceErr
		}
		return writeAudit(ctx, tx.AuditLog, audit)
	})
	if err != nil {
		return nil, err
	}
	updated, err := r.Get(ctx, organizationID, id)
	if err != nil {
		return nil, err
	}
	return &biz.PartnerUpdateResult{Partner: updated}, nil
}

func (r *partnerRepo) SetEnabled(ctx context.Context, organizationID, id uuid.UUID, enabled bool, audit *biz.AuditEvent) (*biz.Partner, error) {
	err := r.data.WithTx(ctx, func(tx *ent.Tx) error {
		existing, err := tx.Partner.Query().Where(partnerent.IDEQ(id), partnerent.OrganizationIDEQ(organizationID)).ForUpdate().Only(ctx)
		if err != nil {
			return mapEntError(err, biz.ErrPartnerNotFound, nil)
		}
		if existing.Enabled == enabled {
			return nil
		}
		if enabled {
			hasRole, err := tx.PartnerRole.Query().Where(partnerroleent.PartnerIDEQ(id), partnerroleent.EnabledEQ(true)).Exist(ctx)
			if err != nil {
				return err
			}
			if !hasRole {
				return biz.ErrPartnerRoleRequired
			}
		}
		if _, err := existing.Update().SetEnabled(enabled).Save(ctx); err != nil {
			return err
		}
		audit.Details["previous_enabled"] = strconv.FormatBool(existing.Enabled)
		return writeAudit(ctx, tx.AuditLog, audit)
	})
	if err != nil {
		return nil, err
	}
	return r.Get(ctx, organizationID, id)
}

func (r *partnerRepo) UpdateRoles(ctx context.Context, organizationID, id uuid.UUID, roles []*biz.PartnerRole, audit *biz.AuditEvent) (*biz.PartnerUpdateResult, error) {
	var previousRoles []*biz.PartnerRole
	err := r.data.WithTx(ctx, func(tx *ent.Tx) error {
		existing, err := tx.Partner.Query().
			Where(partnerent.IDEQ(id), partnerent.OrganizationIDEQ(organizationID)).
			WithRoles(func(query *ent.PartnerRoleQuery) { query.Order(partnerroleent.ByRoleType()) }).
			ForUpdate().Only(ctx)
		if err != nil {
			return mapEntError(err, biz.ErrPartnerNotFound, nil)
		}
		previousRoles = partnerRolesToBiz(existing.Edges.Roles)
		if err := replacePartnerRoles(ctx, tx, id, existing.Edges.Roles, roles); err != nil {
			return err
		}
		// 仅触发档案更新时间，角色以外的主档与子资料不参与本次更新。
		if _, err := existing.Update().Save(ctx); err != nil {
			return err
		}
		audit.Details["from_roles"] = biz.FormatPartnerRolesAuditValue(previousRoles)
		return writeAudit(ctx, tx.AuditLog, audit)
	})
	if err != nil {
		return nil, err
	}
	updated, err := r.Get(ctx, organizationID, id)
	if err != nil {
		return nil, err
	}
	return &biz.PartnerUpdateResult{Partner: updated, PreviousRoles: previousRoles}, nil
}

func (r *partnerRepo) SetPartnerRoleBlacklist(ctx context.Context, organizationID, id uuid.UUID, input biz.PartnerBlacklistUpdate, audit *biz.AuditEvent) (*biz.PartnerBlacklistResult, error) {
	previouslyBlacklisted := false
	err := r.data.WithTx(ctx, func(tx *ent.Tx) error {
		if _, queryErr := tx.Partner.Query().Where(partnerent.IDEQ(id), partnerent.OrganizationIDEQ(organizationID)).ForUpdate().Only(ctx); queryErr != nil {
			return mapEntError(queryErr, biz.ErrPartnerNotFound, nil)
		}
		role, queryErr := tx.PartnerRole.Query().Where(
			partnerroleent.PartnerIDEQ(id),
			partnerroleent.RoleTypeEQ(partnerroleent.RoleType(input.RoleType)),
		).Only(ctx)
		if queryErr != nil {
			return mapEntError(queryErr, biz.ErrPartnerBlacklistRoleRequired, nil)
		}
		previouslyBlacklisted = role.Blacklisted
		update := role.Update().SetBlacklisted(input.Blacklisted)
		if input.Blacklisted {
			update.SetBlacklistReason(input.Reason).SetBlacklistedAt(input.ChangedAt).SetBlacklistedBy(input.ChangedBy)
		} else {
			update.ClearBlacklistReason().ClearBlacklistedAt().ClearBlacklistedBy()
		}
		if _, updateErr := update.Save(ctx); updateErr != nil {
			return updateErr
		}
		audit.Details["previously_blacklisted"] = strconv.FormatBool(previouslyBlacklisted)
		return writeAudit(ctx, tx.AuditLog, audit)
	})
	if err != nil {
		return nil, err
	}
	updated, err := r.Get(ctx, organizationID, id)
	if err != nil {
		return nil, err
	}
	return &biz.PartnerBlacklistResult{Partner: updated, PreviouslyBlacklisted: previouslyBlacklisted}, nil
}

func (r *partnerRepo) Import(ctx context.Context, organizationID uuid.UUID, batch biz.PartnerImportInput, ruleAccess biz.PartnerSettlementRuleWriteAccess, audit *biz.AuditEvent) (*biz.PartnerImportResult, error) {
	result := &biz.PartnerImportResult{}
	err := r.data.WithTx(ctx, func(tx *ent.Tx) error {
		if companyErr := ensureOperatingCompany(ctx, tx, organizationID); companyErr != nil {
			return companyErr
		}
		codes := make([]string, 0, len(batch.Items))
		for _, item := range batch.Items {
			codes = append(codes, item.Code)
		}
		existing, err := tx.Partner.Query().Where(partnerent.OrganizationIDEQ(organizationID), partnerent.CodeIn(codes...)).
			Order(partnerent.ByID()).ForUpdate().WithRoles().
			WithContacts(func(query *ent.PartnerContactQuery) { query.Where(partnercontactent.IsPrimaryEQ(true)) }).All(ctx)
		if err != nil {
			return err
		}
		if batch.Mode == biz.PartnerImportCreateOnly && len(existing) > 0 {
			return biz.ErrPartnerCodeExists
		}
		byCode := make(map[string]*ent.Partner, len(existing))
		for _, item := range existing {
			byCode[partnerCodeValue(item.Code)] = item
		}
		for _, input := range batch.Items {
			if item := byCode[input.Code]; item != nil {
				if err := overwriteImportedPartner(ctx, tx, organizationID, item, input, ruleAccess); err != nil {
					return err
				}
				result.UpdatedCount++
			} else {
				values := *input
				if len(values.Roles) == 0 && batch.DefaultRole.Valid() {
					values.Roles = []*biz.PartnerRole{{Type: batch.DefaultRole, Enabled: true}}
				}
				if !slices.ContainsFunc(values.Roles, func(role *biz.PartnerRole) bool { return role.Enabled }) {
					return biz.ErrPartnerRoleRequired
				}
				create := tx.Partner.Create().
					SetOrganizationID(organizationID).
					SetLegalName(input.LegalName).
					SetNormalizedName(input.NormalizedName).
					SetRegisteredAddress(input.RegisteredAddress).
					SetEnabled(true).
					SetIsCasual(false)
				if input.Code != "" {
					create.SetCode(input.Code)
				}
				if input.UnifiedSocialCreditCode != "" {
					create.SetUnifiedSocialCreditCode(input.UnifiedSocialCreditCode)
				}
				created, saveErr := create.Save(ctx)
				if saveErr != nil {
					return mapEntConstraints(saveErr,
						entConstraintMapping{name: "partner_org_code_key", domainErr: biz.ErrPartnerCodeExists},
						entConstraintMapping{name: "partner_org_name_key", domainErr: biz.ErrPartnerNameExists},
						entConstraintMapping{name: "partner_org_uscc_key", domainErr: biz.ErrPartnerUSCCExists},
					)
				}
				if childErr := createPartnerChildren(ctx, tx, organizationID, created.ID, &values, ruleAccess); childErr != nil {
					return childErr
				}
				result.CreatedCount++
			}
		}
		audit.Details["created_count"] = strconv.Itoa(result.CreatedCount)
		audit.Details["updated_count"] = strconv.Itoa(result.UpdatedCount)
		return writeAudit(ctx, tx.AuditLog, audit)
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

func overwriteImportedPartner(ctx context.Context, tx *ent.Tx, organizationID uuid.UUID, existing *ent.Partner, input *biz.Partner, ruleAccess biz.PartnerSettlementRuleWriteAccess) error {
	update := existing.Update().
		SetLegalName(input.LegalName).
		SetNormalizedName(input.NormalizedName)
	if input.RegisteredAddress != "" {
		update.SetRegisteredAddress(input.RegisteredAddress)
	}
	if input.UnifiedSocialCreditCode != "" {
		update.SetUnifiedSocialCreditCode(input.UnifiedSocialCreditCode)
	}
	if _, err := update.Save(ctx); err != nil {
		return mapEntConstraints(err,
			entConstraintMapping{name: "partner_org_name_key", domainErr: biz.ErrPartnerNameExists},
			entConstraintMapping{name: "partner_org_uscc_key", domainErr: biz.ErrPartnerUSCCExists},
		)
	}
	originalRoles := make(map[biz.PartnerRoleType]bool, len(existing.Edges.Roles))
	for _, role := range existing.Edges.Roles {
		originalRoles[biz.PartnerRoleType(role.RoleType)] = true
	}
	for _, role := range input.Roles {
		if !originalRoles[role.Type] {
			if _, err := tx.PartnerRole.Create().SetPartnerID(existing.ID).SetRoleType(partnerroleent.RoleType(role.Type)).SetEnabled(role.Enabled).Save(ctx); err != nil {
				return mapEntConstraint(err, "partner_role_type_key", biz.ErrPartnerInvalidRole)
			}
		}
	}
	if err := savePartnerRoleSettlementRules(ctx, tx, organizationID, existing.ID, input.Roles, ruleAccess); err != nil {
		return err
	}
	for _, contact := range input.Contacts {
		if !contact.IsPrimary {
			continue
		}
		if len(existing.Edges.Contacts) == 0 {
			return createPartnerContacts(ctx, tx, existing.ID, []*biz.PartnerContact{contact})
		}
		update := existing.Edges.Contacts[0].Update()
		if contact.Name != "" {
			update.SetName(contact.Name)
		}
		if contact.Phone != "" {
			update.SetPhone(contact.Phone)
		}
		if contact.Email != "" {
			update.SetEmail(contact.Email)
		}
		_, err := update.Save(ctx)
		return err
	}
	return nil
}

func withPartnerEdges(query *ent.PartnerQuery) *ent.PartnerQuery {
	return query.
		WithRoles(func(roleQuery *ent.PartnerRoleQuery) {
			roleQuery.Order(partnerroleent.ByRoleType()).WithSettlementRules(func(query *ent.PartnerSettlementRuleQuery) {
				query.Order(partnersettlementruleent.ByCreatedAt())
			})
		}).
		WithContacts(func(contactQuery *ent.PartnerContactQuery) {
			contactQuery.Order(partnercontactent.ByIsPrimary(entsql.OrderDesc()), partnercontactent.ByName())
		}).
		WithAliases(func(aliasQuery *ent.PartnerAliasQuery) {
			aliasQuery.Order(partneraliasent.BySortOrder(), partneraliasent.ByAliasName())
		}).
		WithProfile().
		WithAssignments(func(query *ent.PartnerAssignmentQuery) {
			query.Order(partnerassignmentent.ByRole(), partnerassignmentent.BySortOrder())
		})
}

func createPartnerChildren(ctx context.Context, tx *ent.Tx, organizationID, partnerID uuid.UUID, input *biz.Partner, ruleAccess biz.PartnerSettlementRuleWriteAccess) error {
	for _, role := range input.Roles {
		if _, err := tx.PartnerRole.Create().
			SetPartnerID(partnerID).
			SetRoleType(partnerroleent.RoleType(role.Type)).
			SetEnabled(role.Enabled).
			Save(ctx); err != nil {
			return mapEntConstraint(err, "partner_role_type_key", biz.ErrPartnerInvalidRole)
		}
	}
	if err := savePartnerRoleSettlementRules(ctx, tx, organizationID, partnerID, input.Roles, ruleAccess); err != nil {
		return err
	}
	if err := createPartnerContacts(ctx, tx, partnerID, input.Contacts); err != nil {
		return err
	}
	if err := createPartnerAliases(ctx, tx, partnerID, input.Aliases); err != nil {
		return err
	}
	if err := replacePartnerProfile(ctx, tx, partnerID, input.Profile); err != nil {
		return err
	}
	return replacePartnerAssignments(ctx, tx, organizationID, partnerID, input.Assignments)
}

func replacePartnerProfile(ctx context.Context, tx *ent.Tx, partnerID uuid.UUID, profile *biz.PartnerProfile) error {
	if _, err := tx.PartnerProfile.Delete().Where(partnerprofileent.PartnerIDEQ(partnerID)).Exec(ctx); err != nil {
		return err
	}
	if profile == nil {
		return nil
	}
	if err := validatePartnerProfileRegions(ctx, tx, profile); err != nil {
		return err
	}
	_, err := tx.PartnerProfile.Create().
		SetPartnerID(partnerID).
		SetNameEn(profile.NameEN).
		SetAddressEn(profile.AddressEN).
		SetCountryCode(profile.CountryCode).
		SetProvinceCode(profile.ProvinceCode).
		SetCityCode(profile.CityCode).
		SetDistrictCode(profile.DistrictCode).
		SetAddressDetail(profile.AddressDetail).
		SetNature(profile.Nature).
		SetDevelopmentMethod(profile.DevelopmentMethod).
		SetCustomerTypes(partnerCustomerTypesToStrings(profile.CustomerTypes)).
		SetBusinessTypes(partnerBusinessTypesToStrings(profile.BusinessTypes)).
		SetRemark(profile.Remark).
		Save(ctx)
	return err
}

func partnerCustomerTypesToStrings(values []biz.PartnerCustomerType) []string {
	result := make([]string, 0, len(values))
	for _, value := range values {
		result = append(result, string(value))
	}
	return result
}

func partnerBusinessTypesToStrings(values []biz.PartnerBusinessType) []string {
	result := make([]string, 0, len(values))
	for _, value := range values {
		result = append(result, string(value))
	}
	return result
}

func validatePartnerProfileRegions(ctx context.Context, tx *ent.Tx, profile *biz.PartnerProfile) error {
	if profile.CountryCode != "CN" || profile.ProvinceCode == "" {
		return nil
	}
	province, err := tx.AdministrativeRegion.Query().Where(
		administrativeregionent.CodeEQ(profile.ProvinceCode), administrativeregionent.LevelEQ(1), administrativeregionent.EnabledEQ(true),
	).Only(ctx)
	if err != nil {
		return biz.ErrPartnerInvalidArgument
	}
	if profile.CityCode == "" {
		return nil
	}
	city, err := tx.AdministrativeRegion.Query().Where(
		administrativeregionent.CodeEQ(profile.CityCode), administrativeregionent.LevelEQ(2),
		administrativeregionent.ParentCodeEQ(province.Code), administrativeregionent.EnabledEQ(true),
	).Only(ctx)
	if err != nil {
		return biz.ErrPartnerInvalidArgument
	}
	if profile.DistrictCode == "" {
		return nil
	}
	if _, err := tx.AdministrativeRegion.Query().Where(
		administrativeregionent.CodeEQ(profile.DistrictCode), administrativeregionent.LevelEQ(3),
		administrativeregionent.ParentCodeEQ(city.Code), administrativeregionent.EnabledEQ(true),
	).Only(ctx); err != nil {
		return biz.ErrPartnerInvalidArgument
	}
	return nil
}

// replacePartnerAssignments 重建客户责任人员：归属组织一律派生为 rootOrganizationID
// （客户档案所属公司）；人员是否可担任按当前公司及启用部门/团队成员判定，
// 不包含下属其他公司，用户或成员关系停用时拒绝。
// CREATOR 由用例从当前操作者生成，仅记录创建事实，不要求具备业务责任人资格。
func replacePartnerAssignments(ctx context.Context, tx *ent.Tx, rootOrganizationID, partnerID uuid.UUID, assignments []*biz.PartnerAssignment) error {
	if _, err := tx.PartnerAssignment.Delete().Where(
		partnerassignmentent.PartnerIDEQ(partnerID),
		partnerassignmentent.RoleNEQ(partnerassignmentent.RoleCREATOR),
	).Exec(ctx); err != nil {
		return err
	}
	if len(assignments) == 0 {
		return nil
	}
	subtreeOrganizationIDs, err := companyPersonnelOrganizationIDs(ctx, tx.Client(), rootOrganizationID)
	if err != nil {
		return err
	}
	for _, assignment := range assignments {
		if assignment.Role != biz.PartnerAssignmentCreator {
			validMembership, err := tx.Membership.Query().Where(
				membershipent.UserIDEQ(assignment.UserID), membershipent.OrganizationIDIn(subtreeOrganizationIDs...), membershipent.EnabledEQ(true),
				membershipent.HasUserWith(userent.EnabledEQ(true)),
			).Exist(ctx)
			if err != nil {
				return err
			}
			if !validMembership {
				return biz.ErrPartnerInvalidArgument
			}
		}
		if _, err := tx.PartnerAssignment.Create().SetPartnerID(partnerID).SetUserID(assignment.UserID).
			SetOrganizationID(rootOrganizationID).SetRole(partnerassignmentent.Role(assignment.Role)).
			SetSortOrder(assignment.SortOrder).Save(ctx); err != nil {
			return mapEntConstraint(err, "partnerassignment_partner_id_role_sort_order", biz.ErrPartnerInvalidArgument)
		}
	}
	return nil
}

func createPartnerContacts(ctx context.Context, tx *ent.Tx, partnerID uuid.UUID, contacts []*biz.PartnerContact) error {
	for _, contact := range contacts {
		if contact.Name == "" {
			return biz.ErrPartnerInvalidArgument
		}
		if _, err := tx.PartnerContact.Create().
			SetPartnerID(partnerID).
			SetName(contact.Name).
			SetPhone(contact.Phone).
			SetEmail(contact.Email).
			SetNote(contact.Note).
			SetIsPrimary(contact.IsPrimary).
			Save(ctx); err != nil {
			return mapEntConstraint(err, "partner_primary_contact_key", biz.ErrPartnerPrimaryContactConflict)
		}
	}
	return nil
}

func createPartnerAliases(ctx context.Context, tx *ent.Tx, partnerID uuid.UUID, aliases []*biz.PartnerAlias) error {
	for _, alias := range aliases {
		if _, err := tx.PartnerAlias.Create().
			SetPartnerID(partnerID).
			SetAliasName(alias.AliasName).
			SetNormalizedAliasName(alias.NormalizedAliasName).
			SetSortOrder(alias.SortOrder).
			Save(ctx); err != nil {
			return mapEntConstraint(err, "partner_alias_name_key", biz.ErrPartnerAliasExists)
		}
	}
	return nil
}

func replacePartnerRoles(ctx context.Context, tx *ent.Tx, partnerID uuid.UUID, existing []*ent.PartnerRole, requested []*biz.PartnerRole) error {
	requestedByType := make(map[biz.PartnerRoleType]*biz.PartnerRole, len(requested))
	for _, role := range requested {
		requestedByType[role.Type] = role
	}
	for _, role := range existing {
		requestedRole, keep := requestedByType[biz.PartnerRoleType(role.RoleType)]
		if !keep {
			if role.Blacklisted {
				return biz.ErrPartnerBlacklistedRole
			}
			if _, err := role.Update().SetEnabled(false).Save(ctx); err != nil {
				return err
			}
			continue
		}
		if _, err := role.Update().SetEnabled(requestedRole.Enabled).Save(ctx); err != nil {
			return err
		}
		delete(requestedByType, biz.PartnerRoleType(role.RoleType))
	}
	for _, role := range requestedByType {
		if _, err := tx.PartnerRole.Create().
			SetPartnerID(partnerID).
			SetRoleType(partnerroleent.RoleType(role.Type)).
			SetEnabled(role.Enabled).
			Save(ctx); err != nil {
			return mapEntConstraint(err, "partner_role_type_key", biz.ErrPartnerInvalidRole)
		}
	}
	return nil
}

func savePartnerRoleSettlementRules(ctx context.Context, tx *ent.Tx, organizationID, partnerID uuid.UUID, roles []*biz.PartnerRole, ruleAccess biz.PartnerSettlementRuleWriteAccess) error {
	for _, role := range roles {
		if role.SettlementRule == nil {
			continue
		}
		if role.Type != biz.PartnerRoleCustomer {
			return biz.ErrPartnerSettlementRuleInvalidArgument
		}
		partnerRole, err := tx.PartnerRole.Query().Where(
			partnerroleent.PartnerIDEQ(partnerID),
			partnerroleent.RoleTypeEQ(partnerroleent.RoleType(role.Type)),
		).Only(ctx)
		if err != nil {
			return mapEntError(err, biz.ErrPartnerRoleRequired, nil)
		}
		existingRules, err := tx.PartnerSettlementRule.Query().Where(
			partnersettlementruleent.PartnerRoleIDEQ(partnerRole.ID),
		).ForUpdate().All(ctx)
		if err != nil {
			return err
		}
		if (len(existingRules) == 0 && !ruleAccess.Create) || (len(existingRules) == 1 && !ruleAccess.Update) {
			return biz.ErrPermissionDenied
		}
		if err := validatePartnerCreditCurrency(ctx, tx.Client(), organizationID, role.SettlementRule.CreditLimitMinor, role.SettlementRule.CreditCurrency); err != nil {
			return err
		}
		if len(existingRules) == 0 {
			if _, err := createPartnerSettlementRule(ctx, tx.PartnerSettlementRule.Create().SetPartnerRoleID(partnerRole.ID), role.SettlementRule); err != nil {
				return mapEntConstraint(err, "partner_settlement_rule_role_key", biz.ErrPartnerSettlementRuleExists)
			}
			continue
		}
		if _, err := updatePartnerSettlementRule(ctx, existingRules[0].Update(), role.SettlementRule); err != nil {
			return mapEntConstraint(err, "partner_settlement_rule_role_key", biz.ErrPartnerSettlementRuleExists)
		}
	}
	return nil
}

// partnerCodeValue 解引用可空客商代码，未设置时统一返回空串。
func partnerCodeValue(code *string) string {
	if code == nil {
		return ""
	}
	return *code
}

func partnerToBiz(item *ent.Partner) *biz.Partner {
	result := &biz.Partner{
		ID:                item.ID,
		OrganizationID:    item.OrganizationID,
		Code:              partnerCodeValue(item.Code),
		LegalName:         item.LegalName,
		NormalizedName:    item.NormalizedName,
		RegisteredAddress: item.RegisteredAddress,
		Enabled:           item.Enabled,
		IsCasual:          item.IsCasual,
		Roles:             partnerRolesToBiz(item.Edges.Roles),
		CreatedAt:         item.CreatedAt,
		UpdatedAt:         item.UpdatedAt,
	}
	if item.UnifiedSocialCreditCode != nil {
		result.UnifiedSocialCreditCode = *item.UnifiedSocialCreditCode
	}
	result.Contacts = make([]*biz.PartnerContact, 0, len(item.Edges.Contacts))
	for _, contact := range item.Edges.Contacts {
		result.Contacts = append(result.Contacts, &biz.PartnerContact{
			ID: contact.ID, Name: contact.Name, Phone: contact.Phone, Email: contact.Email, Note: contact.Note,
			IsPrimary: contact.IsPrimary, CreatedAt: contact.CreatedAt, UpdatedAt: contact.UpdatedAt,
		})
	}
	result.Aliases = make([]*biz.PartnerAlias, 0, len(item.Edges.Aliases))
	for _, alias := range item.Edges.Aliases {
		result.Aliases = append(result.Aliases, &biz.PartnerAlias{
			ID: alias.ID, AliasName: alias.AliasName, NormalizedAliasName: alias.NormalizedAliasName,
			SortOrder: alias.SortOrder, CreatedAt: alias.CreatedAt, UpdatedAt: alias.UpdatedAt,
		})
	}
	if profile := item.Edges.Profile; profile != nil {
		result.Profile = &biz.PartnerProfile{
			NameEN: profile.NameEn, AddressEN: profile.AddressEn, CountryCode: profile.CountryCode,
			ProvinceCode: profile.ProvinceCode, CityCode: profile.CityCode, DistrictCode: profile.DistrictCode,
			AddressDetail: profile.AddressDetail, Nature: profile.Nature, DevelopmentMethod: profile.DevelopmentMethod,
			CustomerTypes: partnerCustomerTypesToBiz(profile.CustomerTypes), BusinessTypes: partnerBusinessTypesToBiz(profile.BusinessTypes),
			Remark: profile.Remark,
		}
	}
	result.Assignments = make([]*biz.PartnerAssignment, 0, len(item.Edges.Assignments))
	for _, assignment := range item.Edges.Assignments {
		result.Assignments = append(result.Assignments, &biz.PartnerAssignment{
			ID: assignment.ID, Role: biz.PartnerAssignmentRole(assignment.Role), UserID: assignment.UserID,
			OrganizationID: assignment.OrganizationID, SortOrder: assignment.SortOrder, CreatedAt: assignment.CreatedAt, UpdatedAt: assignment.UpdatedAt,
		})
	}
	return result
}

func partnerCustomerTypesToBiz(values []string) []biz.PartnerCustomerType {
	result := make([]biz.PartnerCustomerType, 0, len(values))
	for _, value := range values {
		result = append(result, biz.PartnerCustomerType(value))
	}
	return result
}

func partnerBusinessTypesToBiz(values []string) []biz.PartnerBusinessType {
	result := make([]biz.PartnerBusinessType, 0, len(values))
	for _, value := range values {
		result = append(result, biz.PartnerBusinessType(value))
	}
	return result
}

func partnerRolesToBiz(items []*ent.PartnerRole) []*biz.PartnerRole {
	roles := make([]*biz.PartnerRole, 0, len(items))
	for _, role := range items {
		result := &biz.PartnerRole{
			Type: biz.PartnerRoleType(role.RoleType), Enabled: role.Enabled, Blacklisted: role.Blacklisted,
			BlacklistReason: role.BlacklistReason, BlacklistedAt: role.BlacklistedAt, BlacklistedBy: role.BlacklistedBy,
		}
		if len(role.Edges.SettlementRules) == 1 {
			result.SettlementRule = partnerSettlementRuleToBiz(role.Edges.SettlementRules[0])
		}
		roles = append(roles, result)
	}
	return roles
}
