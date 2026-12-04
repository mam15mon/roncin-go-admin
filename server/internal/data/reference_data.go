package data

import (
	"context"
	"sort"
	"strconv"
	"strings"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/administrativeregion"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/currency"
	organizationent "github.com/roncin/roncin-go-admin/server/internal/data/ent/organization"
)

type referenceDataRepo struct {
	data *Data
}

func NewReferenceDataRepo(data *Data) biz.ReferenceDataRepo {
	return &referenceDataRepo{data: data}
}

type orgCurrencyContext struct {
	orgID             uuid.UUID
	isSystemWorkspace bool
	baseCurrency      string
	enabledCurrencies []string
}

func (r *referenceDataRepo) resolveOrgCurrencyContext(ctx context.Context, client *ent.Client, organizationID uuid.UUID) (*orgCurrencyContext, error) {
	if organizationID == uuid.Nil {
		return &orgCurrencyContext{isSystemWorkspace: true}, nil
	}

	target, err := client.Organization.Query().Where(organizationent.IDEQ(organizationID), organizationent.EnabledEQ(true)).Only(ctx)
	if err != nil {
		return nil, err
	}
	if target.Kind == organizationent.KindSystem {
		return &orgCurrencyContext{orgID: target.ID, isSystemWorkspace: true}, nil
	}

	current := target
	for current.BaseCurrency == nil || *current.BaseCurrency == "" {
		if current.ParentID == nil {
			return nil, biz.ErrAdminOrganizationCurrency
		}
		current, err = client.Organization.Query().Where(organizationent.IDEQ(*current.ParentID), organizationent.EnabledEQ(true)).Only(ctx)
		if err != nil {
			return nil, err
		}
	}
	return &orgCurrencyContext{orgID: target.ID, baseCurrency: *current.BaseCurrency, enabledCurrencies: target.EnabledCurrencies}, nil
}

func (r *referenceDataRepo) ListCurrencies(ctx context.Context, organizationID uuid.UUID, enabledOnly bool) ([]*biz.Currency, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	orgCtx, err := r.resolveOrgCurrencyContext(ctx, client, organizationID)
	if err != nil {
		return nil, err
	}

	query := client.Currency.Query().Order(ent.Asc(currency.FieldCode))
	if !orgCtx.isSystemWorkspace || enabledOnly {
		query.Where(currency.EnabledEQ(true))
	}
	items, err := query.All(ctx)
	if err != nil {
		return nil, err
	}

	enabledCodes := make(map[string]bool)
	if !orgCtx.isSystemWorkspace {
		codes := orgCtx.enabledCurrencies
		if len(codes) == 0 {
			codes = defaultCompanyEnabledCurrencies(orgCtx.baseCurrency)
		}
		for _, code := range codes {
			enabledCodes[strings.ToUpper(code)] = true
		}
	}

	result := make([]*biz.Currency, 0, len(items))
	for _, item := range items {
		projected := currencyToBiz(item)
		if !orgCtx.isSystemWorkspace {
			projected.IsBaseCurrency = item.Code == orgCtx.baseCurrency
			projected.Enabled = projected.IsBaseCurrency || enabledCodes[item.Code]
		}
		if enabledOnly && !projected.Enabled {
			continue
		}
		result = append(result, projected)
	}

	// 查询已按币种代码排序，分公司仅将本位币移至首位。
	sort.SliceStable(result, func(i, j int) bool {
		return result[i].IsBaseCurrency && !result[j].IsBaseCurrency
	})
	return result, nil
}

func (r *referenceDataRepo) SetCurrencyEnabled(ctx context.Context, organizationID uuid.UUID, code string, enabled bool) (*biz.Currency, error) {
	var result *biz.Currency
	// WithinTransaction 通过 WithTx 管理事务，并让 Data.client 读取同一事务。
	err := r.data.WithinTransaction(ctx, func(txCtx context.Context) error {
		client, err := r.data.client(txCtx)
		if err != nil {
			return err
		}
		orgCtx, err := r.resolveOrgCurrencyContext(txCtx, client, organizationID)
		if err != nil {
			return err
		}

		var lockedOrg *ent.Organization
		query := client.Currency.Query().Where(currency.CodeEQ(code))
		if orgCtx.isSystemWorkspace {
			query.ForUpdate()
		} else {
			// 与公司组织更新使用相同锁序，先锁组织行，再锁全局币种行。
			lockedOrg, err = client.Organization.Query().Where(organizationent.IDEQ(orgCtx.orgID), organizationent.EnabledEQ(true)).ForUpdate().Only(txCtx)
			if err != nil {
				return err
			}
			query.ForShare()
		}
		curr, err := query.Only(txCtx)
		if err != nil {
			return mapEntError(err, biz.ErrCurrencyNotFound, nil)
		}

		workspaceScope := biz.OrganizationKindCompany
		if orgCtx.isSystemWorkspace {
			workspaceScope = biz.OrganizationKindSystem
			if !enabled {
				inUse, err := client.Organization.Query().Where(
					organizationent.KindEQ(organizationent.KindCompany),
					organizationent.EnabledEQ(true),
					organizationent.BaseCurrencyEQ(code),
				).Exist(txCtx)
				if err != nil {
					return err
				}
				if inUse {
					return biz.ErrCurrencyBaseInUse
				}
			}

			updated, err := client.Currency.UpdateOneID(curr.ID).SetEnabled(enabled).Save(txCtx)
			if err != nil {
				return err
			}
			result = currencyToBiz(updated)
		} else {
			isBase := code == orgCtx.baseCurrency
			if !enabled && isBase {
				return biz.ErrCurrencyBaseCannotBeDisabled
			}
			if enabled && !curr.Enabled {
				return biz.ErrCurrencyGloballyDisabled
			}

			currentCurrencies := lockedOrg.EnabledCurrencies
			if len(currentCurrencies) == 0 {
				currentCurrencies = defaultCompanyEnabledCurrencies(orgCtx.baseCurrency)
			}
			currentMap := make(map[string]bool, len(currentCurrencies)+1)
			for _, item := range currentCurrencies {
				currentMap[strings.ToUpper(item)] = true
			}
			currentMap[code] = enabled
			currentMap[orgCtx.baseCurrency] = true
			newCurrencies := make([]string, 0, len(currentMap))
			for code, active := range currentMap {
				if active {
					newCurrencies = append(newCurrencies, code)
				}
			}
			sort.Strings(newCurrencies)

			updated, err := client.Organization.UpdateOneID(lockedOrg.ID).SetEnabledCurrencies(newCurrencies).Save(txCtx)
			if err != nil {
				return err
			}
			result = currencyToBiz(curr)
			result.Enabled = enabled
			result.IsBaseCurrency = isBase
			result.UpdatedAt = updated.UpdatedAt
		}

		audit := &biz.AuditEvent{
			Action:       "master_data.currency.set_enabled",
			ResourceType: "currency",
			ResourceID:   result.ID.String(),
			Result:       "success",
			Details: map[string]string{
				"organization_id": orgCtx.orgID.String(),
				"workspace_scope": string(workspaceScope),
				"code":            code,
				"enabled":         strconv.FormatBool(enabled),
			},
		}
		if orgCtx.orgID != uuid.Nil {
			audit.OrganizationID = &orgCtx.orgID
		}
		if principal, ok := biz.PrincipalFromContext(txCtx); ok && principal.UserID != uuid.Nil {
			audit.UserID = &principal.UserID
		}
		return writeAudit(txCtx, client.AuditLog, audit)
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

func currencyToBiz(item *ent.Currency) *biz.Currency {
	return &biz.Currency{
		ID: item.ID, Code: item.Code, Name: item.Name, Symbol: item.Symbol, MinorUnit: item.MinorUnit,
		Enabled: item.Enabled, CreatedAt: item.CreatedAt, UpdatedAt: item.UpdatedAt,
	}
}

func (r *referenceDataRepo) SearchCurrencies(ctx context.Context, options biz.SelectorListOptions) (*biz.PagedList[*biz.Currency], error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	query := client.Currency.Query().Where(currency.EnabledEQ(true))
	if options.Keyword != "" {
		query.Where(currency.Or(currency.CodeContainsFold(options.Keyword), currency.NameContainsFold(options.Keyword), currency.SearchKeywordsContainsFold(options.Keyword)))
	}
	return paginate(ctx, query.Count, func(ctx context.Context, offset, limit int) ([]*ent.Currency, error) {
		return query.Order(ent.Asc(currency.FieldCode)).Offset(offset).Limit(limit).All(ctx)
	}, options.Page, options.PageSize, infalliblePageConverter(currencyToBiz))
}

func (r *referenceDataRepo) ListAdministrativeRegions(ctx context.Context, query biz.AdministrativeRegionQuery) (*biz.PagedList[*biz.AdministrativeRegion], error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	builder := client.AdministrativeRegion.Query().Where(administrativeregion.EnabledEQ(true))
	if query.Level != 0 {
		builder.Where(administrativeregion.LevelEQ(query.Level))
	}
	if query.ParentCode != nil {
		builder.Where(administrativeregion.ParentCodeEQ(*query.ParentCode))
	}
	if query.Keyword != "" {
		builder.Where(administrativeregion.Or(
			administrativeregion.NameContainsFold(query.Keyword),
			administrativeregion.CodeContains(query.Keyword),
			administrativeregion.SearchKeywordsContainsFold(query.Keyword),
		))
	}
	// Page/PageSize 同时为零表示维护页整表加载：跳过 COUNT 与深分页 OFFSET，一次按代码序返回全部。
	if query.Page == 0 && query.PageSize == 0 {
		entities, err := builder.Order(ent.Asc(administrativeregion.FieldCode)).All(ctx)
		if err != nil {
			return nil, err
		}
		items := make([]*biz.AdministrativeRegion, 0, len(entities))
		for _, entity := range entities {
			items = append(items, convertAdministrativeRegion(entity))
		}
		return &biz.PagedList[*biz.AdministrativeRegion]{Items: items, Total: len(items), Page: 1, PageSize: len(items)}, nil
	}
	return paginate(ctx, builder.Count, func(ctx context.Context, offset, limit int) ([]*ent.AdministrativeRegion, error) {
		return builder.Order(ent.Asc(administrativeregion.FieldCode)).Offset(offset).Limit(limit).All(ctx)
	}, query.Page, query.PageSize, infalliblePageConverter(convertAdministrativeRegion))
}

func convertAdministrativeRegion(item *ent.AdministrativeRegion) *biz.AdministrativeRegion {
	return &biz.AdministrativeRegion{
		ID: item.ID, Code: item.Code, Name: item.Name, Level: item.Level,
		ParentCode: item.ParentCode, RegionType: item.RegionType, Source: item.Source,
		SourceVersion: item.SourceVersion, Enabled: item.Enabled, CreatedAt: item.CreatedAt, UpdatedAt: item.UpdatedAt,
	}
}

var _ biz.ReferenceDataRepo = (*referenceDataRepo)(nil)
