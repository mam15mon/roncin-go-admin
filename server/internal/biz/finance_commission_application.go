package biz

import (
	"context"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-kratos/kratos/v3/errors"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

// 月度提成申请的稳定领域错误：提交/重提、候选读取与本人详情的统一语义。
var (
	// ErrCommissionApplicationNotFound 本人详情查询未命中本人申请：他人或跨组织
	// 申请一律按不存在处理，不泄露记录事实。
	ErrCommissionApplicationNotFound = errors.NotFound("FINANCE_COMMISSION_APPLICATION_NOT_FOUND", "提成申请不存在")
	ErrCommissionApplicationInvalid  = errors.BadRequest("FINANCE_COMMISSION_APPLICATION_INVALID", "提成申请参数不合法")
	// ErrCommissionApplicationEmployeeInvalid 提交主体的组织成员关系缺失或停用。
	ErrCommissionApplicationEmployeeInvalid = errors.Conflict("FINANCE_COMMISSION_APPLICATION_EMPLOYEE_INVALID", "当前用户不是当前组织的有效成员")
	// ErrCommissionApplicationEmpty 截止日以前没有任何合格未申请提成：拒绝提交，
	// 不创建空申请。
	ErrCommissionApplicationEmpty    = errors.Conflict("FINANCE_COMMISSION_APPLICATION_EMPTY", "截至上一自然月末暂无可申请的合格提成")
	ErrCommissionApplicationNegative = errors.Conflict("FINANCE_COMMISSION_APPLICATION_NEGATIVE", "本期应发为负，将在以后的申请中抵扣")
	// ErrCommissionApplicationConflict 月度唯一键下的状态门禁：当月已存在任何
	// 状态的申请头时空提交稳定拒绝，重提必须走显式申请 ID 的 Resubmit 路径；
	// 并发提交唯一索引兜底同样映射到该错误。
	ErrCommissionApplicationConflict = errors.Conflict("FINANCE_COMMISSION_APPLICATION_CONFLICT", "该月申请已存在，请在申请详情中查看进度或重新提交")
	// ErrCommissionApplicationStatusConflict 审批门禁（design §5.2/§5.3）：申请头
	// expected_version 与 PENDING_REVIEW 双重校验不通过——并发批准/驳回/重提只有
	// 一个事务成功，后到者按「已被处理」稳定拒绝，不做部分批准。
	ErrCommissionApplicationStatusConflict = errors.Conflict("FINANCE_COMMISSION_APPLICATION_STATUS_CONFLICT", "该申请已被处理，请刷新后重试")
)

// CommissionApplicationStatus 是月度提成申请头状态，与申请头 CHECK 同源。
type CommissionApplicationStatus string

const (
	CommissionApplicationPendingReview CommissionApplicationStatus = "PENDING_REVIEW"
	CommissionApplicationRejected      CommissionApplicationStatus = "REJECTED"
	CommissionApplicationApproved      CommissionApplicationStatus = "APPROVED"
	CommissionApplicationPaid          CommissionApplicationStatus = "PAID"
)

// FinanceCommissionApplication 是员工在组织内按提交自然月形成的申请头投影；
// 金额与覆盖月份为提交当时快照，驳回后重提保留原申请月份。
// 员工、组织及操作人姓名是财务读取时按 ID 解析的展示投影。
type FinanceCommissionApplication struct {
	ID, OrganizationID, EmployeeID                  uuid.UUID
	ApplicationMonth, CoverageTo                    string
	Status                                          CommissionApplicationStatus
	Version                                         uint64
	LineCount                                       int
	BaseCurrency                                    string
	TotalCommissionAmount, TotalCNYCommissionAmount decimal.Decimal
	SubmittedAt                                     time.Time
	SubmittedBy                                     uuid.UUID
	SubmittedByName                                 string
	PaidAt                                          *time.Time
	PaidBy                                          *uuid.UUID
	PaidByName                                      *string
	DecidedAt                                       *time.Time
	DecidedBy                                       *uuid.UUID
	DecidedByName                                   *string
	DecisionReason                                  *string
	CreatedAt, UpdatedAt                            time.Time
	EmployeeName, OrganizationName                  string
}

// FinanceCommissionApplicationLine 保存订单累计差额或本次纳入的手工奖惩。
type FinanceCommissionApplicationLine struct {
	ID, OrganizationID, EmployeeID, ApplicationID                uuid.UUID
	OrderID, ManualAdjustmentID                                  *uuid.UUID
	LineType, OrderNo, RulesSnapshot, ManualReason, BaseCurrency string
	PersonnelRole                                                CommissionPersonnelRole
	CumulativeAmount, PreviouslyAppliedAmount                    decimal.Decimal
	ReceivableSnapshot, PayableSnapshot, RealizedRevenueSnapshot decimal.Decimal
	CommissionAmount, CNYCommissionAmount, CNYExchangeRate       decimal.Decimal
	CreatedAt                                                    time.Time
}

// FinanceCommissionApplicationDetail 是本人/财务申请详情：申请头与明细快照。
type FinanceCommissionApplicationDetail struct {
	Application *FinanceCommissionApplication
	Lines       []*FinanceCommissionApplicationLine
}

// WorkbenchApplicationFilter 是本人申请历史的服务端分页筛选。
type WorkbenchApplicationFilter struct {
	Page, PageSize int
	Status         CommissionApplicationStatus
}

// CommissionApplicationFinanceFilter 是财务申请列表的服务端分页筛选：组织范围
// 由 Service 按 system.finance.commission.read 显式解析后传入，跨组织查询必须
// 显式携带组织；员工、状态与提交月为可选过滤。
type CommissionApplicationFinanceFilter struct {
	Page, PageSize   int
	EmployeeID       uuid.UUID
	Status           CommissionApplicationStatus
	ApplicationMonth string
}

// CommissionApplicationPeriod 由服务端财务业务日期推导提交月与覆盖截止日：
// application_month 为提交发生的自然月（YYYY-MM），coverage_to 固定为前一自然月
// 最后一天（YYYY-MM-DD）。当前自然月来源因晚于 coverage_to 只能进入累计中，
// 结构上拒绝当月数据提前申请。
func CommissionApplicationPeriod(today string) (applicationMonth, coverageTo string, valid bool) {
	if !validFinanceDate(today) {
		return "", "", false
	}
	parsed, err := time.ParseInLocation("2006-01-02", today, time.UTC)
	if err != nil {
		return "", "", false
	}
	monthStart := time.Date(parsed.Year(), parsed.Month(), 1, 0, 0, 0, 0, time.UTC)
	return monthStart.Format("2006-01"), monthStart.AddDate(0, 0, -1).Format("2006-01-02"), true
}

// ValidCommissionApplicationMonth 校验 YYYY-MM 归属月过滤参数。
func ValidCommissionApplicationMonth(value string) bool {
	parsed, err := time.ParseInLocation("2006-01", value, time.UTC)
	if err != nil {
		return false
	}
	return parsed.Format("2006-01") == value
}

func validCommissionApplicationStatus(status CommissionApplicationStatus) bool {
	switch status {
	case CommissionApplicationPendingReview, CommissionApplicationRejected, CommissionApplicationApproved, CommissionApplicationPaid:
		return true
	default:
		return false
	}
}

type FinanceCommissionApplicationRepo interface {
	Estimate(ctx context.Context, scope WorkbenchScope, cutoff string) (*CommissionEstimate, error)
	PreviewResubmission(ctx context.Context, scope WorkbenchScope, id uuid.UUID, expectedVersion uint64) (*CommissionEstimate, error)
	DeleteApplication(ctx context.Context, scope WorkbenchScope, id uuid.UUID, expectedVersion uint64) error
	MarkPaid(ctx context.Context, organizationIDs []uuid.UUID, actor uuid.UUID, versions map[uuid.UUID]uint64) error
	ListManual(ctx context.Context, organizationIDs []uuid.UUID, employee uuid.UUID, page, size int) ([]*CommissionManualAdjustment, int, error)
	CreateManual(ctx context.Context, organizationID, actor, employee uuid.UUID, direction string, amount decimal.Decimal, reason, idempotencyKey string) (*CommissionManualAdjustment, error)
	DeleteManual(ctx context.Context, organizationIDs []uuid.UUID, actor, id uuid.UUID, expectedVersion uint64) error
	// Submit 提交本人月度申请（仅用于新建）：会话固定本人与当前组织，服务端以
	// 财务业务日期推导提交月与覆盖截止日，在共享事务内全量重算候选并固化申请头
	// 与明细；当月已存在任何状态的申请头时稳定冲突，不承担重提语义。
	Submit(ctx context.Context, scope WorkbenchScope) (*FinanceCommissionApplication, error)
	Resubmit(ctx context.Context, scope WorkbenchScope, id uuid.UUID, expectedVersion uint64) (*FinanceCommissionApplication, error)
	// ListMyApplications 返回本人申请历史分页。
	ListMyApplications(ctx context.Context, scope WorkbenchScope, filter WorkbenchApplicationFilter) (*PagedList[*FinanceCommissionApplication], error)
	// GetMyApplication 返回本人单张申请详情；他人或跨组织申请按不存在处理。
	GetMyApplication(ctx context.Context, scope WorkbenchScope, id uuid.UUID) (*FinanceCommissionApplicationDetail, error)
	// ListForOrganization 财务申请列表：组织范围显式来自 read 权限解析，按
	// 员工/状态/提交月过滤并服务端分页；填充员工与组织展示名。
	ListForOrganization(ctx context.Context, organizationIDs []uuid.UUID, filter CommissionApplicationFinanceFilter) (*PagedList[*FinanceCommissionApplication], error)
	Export(ctx context.Context, organizationID, actor uuid.UUID, filter CommissionApplicationFinanceFilter) ([]*FinanceCommissionApplication, error)
	// GetForOrganization 财务申请详情包含申请头审计字段与明细快照；
	// 跨组织申请按不存在处理。
	GetForOrganization(ctx context.Context, organizationIDs []uuid.UUID, id uuid.UUID) (*FinanceCommissionApplicationDetail, error)
	Approve(ctx context.Context, organizationIDs []uuid.UUID, decisionMaker, id uuid.UUID, expectedVersion uint64) (*FinanceCommissionApplication, error)
	// Reject 整单驳回（design §5.3）：原因必填；只改变申请头状态与决策审计并
	// 递增版本，员工重新提交时重新计算明细。
	Reject(ctx context.Context, organizationIDs []uuid.UUID, decisionMaker, id uuid.UUID, expectedVersion uint64, reason string) (*FinanceCommissionApplication, error)
}

type FinanceCommissionApplicationUsecase struct {
	repo FinanceCommissionApplicationRepo
}

func NewFinanceCommissionApplicationUsecase(repo FinanceCommissionApplicationRepo) *FinanceCommissionApplicationUsecase {
	return &FinanceCommissionApplicationUsecase{repo: repo}
}

// Submit 提交本人月度申请：无业务参数，主体与组织固定取自会话；仅用于新建，
// 当月已存在申请头时稳定冲突。
func (u *FinanceCommissionApplicationUsecase) Submit(ctx context.Context, scope WorkbenchScope) (*FinanceCommissionApplication, error) {
	if !validWorkbenchScope(scope) {
		return nil, ErrWorkbenchInvalid
	}
	if !scope.CanOperateBusiness {
		return nil, ErrOperatingCompanyRequired
	}
	return u.repo.Submit(ctx, scope)
}

// Resubmit 显式重提本人被驳回的月度申请：application_id + expected_version
// 定位原申请，主体与组织取自会话。原申请保留 ID，在同一事务内重算并递增版本。
func (u *FinanceCommissionApplicationUsecase) Resubmit(ctx context.Context, scope WorkbenchScope, id uuid.UUID, expectedVersion uint64) (*FinanceCommissionApplication, error) {
	if !validWorkbenchScope(scope) || id == uuid.Nil || expectedVersion == 0 {
		return nil, ErrCommissionApplicationInvalid
	}
	if !scope.CanOperateBusiness {
		return nil, ErrOperatingCompanyRequired
	}
	return u.repo.Resubmit(ctx, scope, id, expectedVersion)
}

// ListMyApplications 返回本人申请历史分页。
func (u *FinanceCommissionApplicationUsecase) ListMyApplications(ctx context.Context, scope WorkbenchScope, filter WorkbenchApplicationFilter) (*PagedList[*FinanceCommissionApplication], error) {
	if !validWorkbenchScope(scope) || !ValidListPagination(filter.Page, filter.PageSize) ||
		(filter.Status != "" && !validCommissionApplicationStatus(filter.Status)) {
		return nil, ErrWorkbenchInvalid
	}
	return u.repo.ListMyApplications(ctx, scope, filter)
}

// GetMyApplication 返回本人单张申请详情；参数缺失或他人申请按不存在处理。
func (u *FinanceCommissionApplicationUsecase) GetMyApplication(ctx context.Context, scope WorkbenchScope, id uuid.UUID) (*FinanceCommissionApplicationDetail, error) {
	if !validWorkbenchScope(scope) || id == uuid.Nil {
		return nil, ErrCommissionApplicationNotFound
	}
	return u.repo.GetMyApplication(ctx, scope, id)
}

// ListForOrganization 财务申请列表：组织范围必须显式来自 read 权限解析，
// 分页、状态与提交月过滤在领域入口统一校验。
func (u *FinanceCommissionApplicationUsecase) ListForOrganization(ctx context.Context, organizationIDs []uuid.UUID, filter CommissionApplicationFinanceFilter) (*PagedList[*FinanceCommissionApplication], error) {
	if !validCommissionOrganizationIDs(organizationIDs) || !ValidListPagination(filter.Page, filter.PageSize) ||
		(filter.Status != "" && !validCommissionApplicationStatus(filter.Status)) ||
		(filter.ApplicationMonth != "" && !ValidCommissionApplicationMonth(filter.ApplicationMonth)) {
		return nil, ErrCommissionApplicationInvalid
	}
	return u.repo.ListForOrganization(ctx, organizationIDs, filter)
}

// Export 导出当前公司完整筛选结果。常规列表分页限制仍由 ListForOrganization 校验。
func (u *FinanceCommissionApplicationUsecase) Export(ctx context.Context, organizationID, actorID uuid.UUID, filter CommissionApplicationFinanceFilter) ([]*FinanceCommissionApplication, error) {
	if organizationID == uuid.Nil || actorID == uuid.Nil ||
		(filter.Status != "" && !validCommissionApplicationStatus(filter.Status)) ||
		(filter.ApplicationMonth != "" && !ValidCommissionApplicationMonth(filter.ApplicationMonth)) {
		return nil, ErrCommissionApplicationInvalid
	}
	return u.repo.Export(ctx, organizationID, actorID, filter)
}

// GetForOrganization 财务申请详情：组织范围显式来自 read 权限解析，跨组织
// 申请按不存在处理，不泄露记录事实。
func (u *FinanceCommissionApplicationUsecase) GetForOrganization(ctx context.Context, organizationIDs []uuid.UUID, id uuid.UUID) (*FinanceCommissionApplicationDetail, error) {
	if !validCommissionOrganizationIDs(organizationIDs) || id == uuid.Nil {
		return nil, ErrCommissionApplicationNotFound
	}
	return u.repo.GetForOrganization(ctx, organizationIDs, id)
}

// Approve 整单批准：申请头 expected_version 防并发覆盖，决策人取自当前会话；
// 仓储在申请行锁内校验状态和版本。
func (u *FinanceCommissionApplicationUsecase) Approve(ctx context.Context, organizationIDs []uuid.UUID, decisionMaker, id uuid.UUID, expectedVersion uint64) (*FinanceCommissionApplication, error) {
	if !validCommissionOrganizationIDs(organizationIDs) || decisionMaker == uuid.Nil || id == uuid.Nil || expectedVersion == 0 {
		return nil, ErrCommissionApplicationInvalid
	}
	return u.repo.Approve(ctx, organizationIDs, decisionMaker, id, expectedVersion)
}

// Reject 整单驳回：原因必填（空原因或超长原因稳定拒绝），决策人取自当前会话。
func (u *FinanceCommissionApplicationUsecase) Reject(ctx context.Context, organizationIDs []uuid.UUID, decisionMaker, id uuid.UUID, expectedVersion uint64, reason string) (*FinanceCommissionApplication, error) {
	reason = strings.TrimSpace(reason)
	if !validCommissionOrganizationIDs(organizationIDs) || decisionMaker == uuid.Nil || id == uuid.Nil ||
		expectedVersion == 0 || reason == "" || utf8.RuneCountInString(reason) > 500 {
		return nil, ErrCommissionApplicationInvalid
	}
	return u.repo.Reject(ctx, organizationIDs, decisionMaker, id, expectedVersion, reason)
}
