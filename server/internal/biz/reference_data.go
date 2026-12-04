package biz

import (
	"context"
	"regexp"
	"strings"
	"time"

	"github.com/go-kratos/kratos/v3/errors"
	"github.com/google/uuid"
)

var (
	ErrReferenceDataInvalidArgument = errors.BadRequest("REFERENCE_DATA_INVALID_ARGUMENT", "基础字典查询参数不合法")
	ErrCurrencyBaseCannotBeDisabled = errors.BadRequest("CURRENCY_BASE_CANNOT_BE_DISABLED", "本位币不可禁用")
	ErrCurrencyBaseInUse            = errors.BadRequest("CURRENCY_BASE_IN_USE", "该币种已被启用中的公司设为本位币，不能全局停用")
	ErrCurrencyGloballyDisabled     = errors.BadRequest("CURRENCY_GLOBALLY_DISABLED", "该币种已在全局货币主库中停用，无法在分公司启用")
	ErrCurrencyNotFound             = errors.NotFound("CURRENCY_NOT_FOUND", "货币币种不存在")
)

var administrativeRegionCodePattern = regexp.MustCompile(`^\d{12}$`)

type Currency struct {
	ID             uuid.UUID
	Code           string
	Name           string
	Symbol         string
	MinorUnit      int
	Enabled        bool
	IsBaseCurrency bool
	CreatedAt      time.Time
	UpdatedAt      time.Time
}

type AdministrativeRegion struct {
	ID            uuid.UUID
	Code          string
	Name          string
	Level         int
	ParentCode    *string
	RegionType    *string
	Source        string
	SourceVersion *string
	Enabled       bool
	CreatedAt     time.Time
	UpdatedAt     time.Time
}

type AdministrativeRegionQuery struct {
	Level      int
	ParentCode *string
	Keyword    string
	Page       int
	PageSize   int
}

type ReferenceDataRepo interface {
	ListCurrencies(ctx context.Context, organizationID uuid.UUID, enabledOnly bool) ([]*Currency, error)
	SearchCurrencies(context.Context, SelectorListOptions) (*PagedList[*Currency], error)
	SetCurrencyEnabled(ctx context.Context, organizationID uuid.UUID, code string, enabled bool) (*Currency, error)
	ListAdministrativeRegions(context.Context, AdministrativeRegionQuery) (*PagedList[*AdministrativeRegion], error)
}

type ReferenceDataUsecase struct {
	repo ReferenceDataRepo
}

func NewReferenceDataUsecase(repo ReferenceDataRepo) *ReferenceDataUsecase {
	return &ReferenceDataUsecase{repo: repo}
}

func (uc *ReferenceDataUsecase) ListCurrencies(ctx context.Context, organizationID uuid.UUID, enabledOnly bool) ([]*Currency, error) {
	return uc.repo.ListCurrencies(ctx, organizationID, enabledOnly)
}

func (uc *ReferenceDataUsecase) SetCurrencyEnabled(ctx context.Context, organizationID uuid.UUID, code string, enabled bool) (*Currency, error) {
	code = strings.ToUpper(strings.TrimSpace(code))
	if code == "" {
		return nil, ErrReferenceDataInvalidArgument
	}
	return uc.repo.SetCurrencyEnabled(ctx, organizationID, code, enabled)
}

func (uc *ReferenceDataUsecase) SearchCurrencies(ctx context.Context, options SelectorListOptions) (*PagedList[*Currency], error) {
	options.Keyword = strings.TrimSpace(options.Keyword)
	if !ValidListPagination(options.Page, options.PageSize) || len([]rune(options.Keyword)) > 100 {
		return nil, ErrReferenceDataInvalidArgument
	}
	return uc.repo.SearchCurrencies(ctx, options)
}

func (uc *ReferenceDataUsecase) ListAdministrativeRegions(ctx context.Context, query AdministrativeRegionQuery) (*PagedList[*AdministrativeRegion], error) {
	query.Keyword = strings.TrimSpace(query.Keyword)
	// Page/PageSize 同时为零表示维护页整表加载，跳过分页校验，仓储层返回全量。
	fullList := query.Page == 0 && query.PageSize == 0
	if query.Level < 0 || query.Level > 3 || (!fullList && !ValidListPagination(query.Page, query.PageSize)) {
		return nil, ErrReferenceDataInvalidArgument
	}
	if query.Level <= 1 {
		if query.ParentCode != nil {
			return nil, ErrReferenceDataInvalidArgument
		}
	} else {
		if query.ParentCode == nil {
			return nil, ErrReferenceDataInvalidArgument
		}
		parentCode := strings.TrimSpace(*query.ParentCode)
		if !administrativeRegionCodePattern.MatchString(parentCode) {
			return nil, ErrReferenceDataInvalidArgument
		}
		query.ParentCode = &parentCode
	}
	if len([]rune(query.Keyword)) > 100 {
		return nil, ErrReferenceDataInvalidArgument
	}
	return uc.repo.ListAdministrativeRegions(ctx, query)
}
