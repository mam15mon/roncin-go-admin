package biz

import (
	"context"
	"time"

	"github.com/go-kratos/kratos/v3/errors"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

// ErrWorkbenchInvalid 是工作台读接口的统一参数错误：主体、组织、分页、状态或
// 日期过滤不合法时返回，不区分内部细节。
var ErrWorkbenchInvalid = errors.BadRequest("WORKBENCH_INVALID_ARGUMENT", "工作台查询参数不合法")

// 工作台聚合的有界上限：Overview 只携带少量记录，明细统一分页且 pageSize ≤ 200。
const (
	// WorkbenchOverviewRecentOrderLimit 是 Overview 内置的近期订单条数上限。
	WorkbenchOverviewRecentOrderLimit = 5
	// WorkbenchUpcomingScheduleLimit 是概览内置的临期航期条数上限。
	WorkbenchUpcomingScheduleLimit = 8
	// WorkbenchUpcomingScheduleWindowDays 是从业务日期起向后包含的自然日数。
	WorkbenchUpcomingScheduleWindowDays = 7
	// WorkbenchEstimatedScanLimit 是「预计可计提」候选来源的有界扫描上限：
	// 超出部分不参与金额合计，只以 HasMore 标记金额为不完整下界。
	WorkbenchEstimatedScanLimit = 20
	// WorkbenchCorrectionScanLimit 是待审批费用更正的有界扫描上限。
	WorkbenchCorrectionScanLimit = 50
	// WorkbenchCorrectionItemLimit 是 Overview 摘要内返回的费用更正待办上限。
	WorkbenchCorrectionItemLimit = 5
)

// WorkbenchScope 是工作台读模型的服务端主体范围：全部字段由 Service 从会话与
// 权限范围解析，不信任任何客户端提交的员工或组织改写参数。
type WorkbenchScope struct {
	// OrganizationID 是当前工作区组织；所有查询固定限定在该组织内。
	OrganizationID uuid.UUID
	// UserID 是当前登录用户；本人接口固定 employee_id/user_id = 该值。
	UserID uuid.UUID
	// Today 是服务端统一财务业务日期（YYYY-MM-DD），用于门禁的「尚未结束」判定。
	Today string
	// Now 是服务端当前时刻，用于本年/本月已发累计窗口（上海业务时区）。
	Now time.Time
	// CommissionReadable 表示当前用户对当前组织具备 system.finance.commission.read。
	CommissionReadable bool
	// CommissionManageable 表示当前用户对当前组织具备 system.finance.commission.manage。
	CommissionManageable bool
	// CanOperateBusiness 决定本人业务申请是否可办理，不影响只读查询。
	CanOperateBusiness bool
	// IsBootstrapAdmin 透传给补录审批实时资格判定。
	IsBootstrapAdmin bool
	// ReadableOrderBusinessTypes 是当前公司内具备读取权限的已开放订单品类。
	ReadableOrderBusinessTypes []OrderBusinessType
	// 两类逐笔待办读取能力与订单读取能力取交集，审核权限不能代替费用读取。
	ReadableFeeBusinessTypes      []OrderBusinessType
	ReadableAbnormalBusinessTypes []OrderBusinessType
}

func validWorkbenchScope(scope WorkbenchScope) bool {
	return scope.OrganizationID != uuid.Nil && scope.UserID != uuid.Nil && validFinanceDate(scope.Today) && !scope.Now.IsZero()
}

// WorkbenchAssignmentWindow 是「方案区间 ∩ 员工分配区间」的实际有效闭区间投影；
// EffectiveTo 为空串表示正无穷。
type WorkbenchAssignmentWindow struct {
	EffectiveFrom string
	EffectiveTo   string
}

// WorkbenchActualAssignmentWindow 计算方案与分配的区间交集：任一侧未启用直接
// 失效；起点取两者较晚者（空串视为负无穷），终点取两者较早者（空串视为正无穷），
// 起点晚于终点时区间为空。
func WorkbenchActualAssignmentWindow(ruleEnabled bool, ruleFrom, ruleTo, assignmentFrom, assignmentTo string) (WorkbenchAssignmentWindow, bool) {
	if !ruleEnabled {
		return WorkbenchAssignmentWindow{}, false
	}
	from := assignmentFrom
	if ruleFrom != "" && (from == "" || ruleFrom > from) {
		from = ruleFrom
	}
	to := assignmentTo
	if ruleTo != "" && (to == "" || ruleTo < to) {
		to = ruleTo
	}
	if to != "" && from > to {
		return WorkbenchAssignmentWindow{}, false
	}
	return WorkbenchAssignmentWindow{EffectiveFrom: from, EffectiveTo: to}, true
}

// WorkbenchEligibilityFacts 是仓储门禁查询的原始事实，由 biz 统一判定门禁语义。
type WorkbenchEligibilityFacts struct {
	// ActiveWindows 是未取消且实际区间尚未结束的分配段投影（方案已启用）。
	ActiveWindows []WorkbenchAssignmentWindow
	// HasCommissionHistory 表示存在本人 DRAFT/CONFIRMED/PAID 历史提成单。
	HasCommissionHistory bool
	// HasAdjustmentHistory 表示存在本人 DRAFT/CONFIRMED/PAID 历史提成调整单。
	HasAdjustmentHistory bool
}

// ResolveWorkbenchEligibility 按设计 §4.2 判定提成模块门禁：
// 当前/未来有效方案员工分配（方案启用且实际区间未结束）或本人非取消历史提成/
// 调整记录任一成立即为真；订单协作、提成归属与已取消记录不能开启门禁。
// 第二返回值是最近未来实际生效日（YYYY-MM-DD），供页面说明方案尚未生效。
func ResolveWorkbenchEligibility(facts WorkbenchEligibilityFacts, today string) (bool, string) {
	nextEffectiveDate := ""
	for _, window := range facts.ActiveWindows {
		if window.EffectiveFrom > today && (nextEffectiveDate == "" || window.EffectiveFrom < nextEffectiveDate) {
			nextEffectiveDate = window.EffectiveFrom
		}
	}
	eligible := len(facts.ActiveWindows) > 0 || facts.HasCommissionHistory || facts.HasAdjustmentHistory
	if !eligible {
		nextEffectiveDate = ""
	}
	return eligible, nextEffectiveDate
}

// WorkbenchPaidPeriodRange 返回本年/本月已发累计窗口起点（上海业务时区零点）。
// 数据层以 paid_at >= 起点过滤 PAID 提成单。
func WorkbenchPaidPeriodRange(now time.Time) (yearStart, monthStart time.Time) {
	local := now.In(ExchangeRateBusinessLocation())
	yearStart = time.Date(local.Year(), 1, 1, 0, 0, 0, 0, ExchangeRateBusinessLocation())
	monthStart = time.Date(local.Year(), local.Month(), 1, 0, 0, 0, 0, ExchangeRateBusinessLocation())
	return yearStart, monthStart
}

// WorkbenchUpcomingScheduleRange 返回上海业务日期起至第七天的闭区间。
func WorkbenchUpcomingScheduleRange(today string) (from, through string, err error) {
	start, err := time.Parse(time.DateOnly, today)
	if err != nil {
		return "", "", err
	}
	return today, start.AddDate(0, 0, WorkbenchUpcomingScheduleWindowDays).Format(time.DateOnly), nil
}

// WorkbenchScheduleDaysUntil 计算两个上海业务日期间的自然日差。
func WorkbenchScheduleDaysUntil(today, scheduleDate string) (int32, error) {
	start, err := time.Parse(time.DateOnly, today)
	if err != nil {
		return 0, err
	}
	schedule, err := time.Parse(time.DateOnly, scheduleDate)
	if err != nil {
		return 0, err
	}
	return int32((schedule.Unix() - start.Unix()) / int64(24*time.Hour/time.Second)), nil
}

// WorkbenchOverview 是 Overview 接口的领域投影。
type WorkbenchOverview struct {
	Eligible          bool
	NextEffectiveDate string
	BaseCurrency      string
	// CommissionSummary 仅在门禁为真时由仓储填充；为假时保持 nil，
	// 服务端不返回提成金额模块。
	RecentOrders  []*WorkbenchRecentOrder
	Todos         WorkbenchTodoSummary
	OrderOverview WorkbenchOrderOverview
	// Finance 仅在当前用户对当前组织具备财务提成读取权限时由仓储填充。
	Finance *WorkbenchFinanceSummary
}

// WorkbenchOrderOverview 汇总本人有权读取的活跃协作订单与临期航期。
type WorkbenchOrderOverview struct {
	ActiveOrderCount      int
	UnlockedOrderCount    int
	UpcomingSchedules     []WorkbenchScheduleReminder
	UpcomingScheduleCount int
}

// WorkbenchScheduleReminder 是出口预计离港或进口预计到港提醒。
type WorkbenchScheduleReminder struct {
	OrderID      uuid.UUID
	OrderNo      string
	BusinessType string
	CustomerName string
	FlowStatus   string
	ScheduleKind string
	ScheduleDate string
	DaysUntil    int32
}

// WorkbenchRecentOrder 是本人真实协作且有权读取的近期四类订单投影。
type WorkbenchRecentOrder struct {
	OrderID           uuid.UUID
	OrderNo           string
	BusinessType      string
	CustomerName      string
	FlowStatus        string
	TerminationStatus string
	OrderDate         string
	CreatedAt         time.Time
}

// WorkbenchTodoSummary 只聚合现有事实可准确判定的作业待办。
type WorkbenchTodoSummary struct {
	// UnbilledFeeCount 是本人具备费用读取权限的协作订单上仍需记账、未被替代且无有效账单占用的费用数量。
	UnbilledFeeCount int
	// OpenAbnormalCount 是本人协作订单上未解决异常的数量。
	OpenAbnormalCount int
}

// WorkbenchFinanceSummary 是财务/审批摘要：只有计数、少量记录与权限标记，
// 实际动作仍走原业务接口并重新鉴权。
type WorkbenchFinanceSummary struct {
	CanReadCommission                 bool
	CanManageCommission               bool
	PendingCommissionApplicationCount int
	PendingCorrectionApprovalCount    int
	PendingCorrectionApprovals        []*WorkbenchCorrectionApprovalItem
	CorrectionApprovalsTruncated      bool
}

// WorkbenchCorrectionApprovalItem 是当前用户实时有权审批的待审费用更正。
type WorkbenchCorrectionApprovalItem struct {
	RequestID       uuid.UUID
	OrderID         uuid.UUID
	OrderNo         string
	BusinessType    string
	FeeCode         string
	FeeName         string
	Currency        string
	Amount          decimal.Decimal
	Reason          string
	RequestedByName string
	RequestedAt     time.Time
}

// WorkbenchMyReceivable 是与本人提成归属相关的已确认应收未结项投影；
// 金额为账单原币，不同币种不合计。
type WorkbenchMyReceivable struct {
	BillID              uuid.UUID
	BillNo              string
	SettlementPartyName string
	Currency            string
	TotalAmount         decimal.Decimal
	UnverifiedAmount    decimal.Decimal
	BillDate            *string
	DueDate             *string
	OverdueDays         int32
}

// WorkbenchOrderFilter 是本人近期订单的服务端分页参数。
type WorkbenchOrderFilter struct {
	Page, PageSize int
}

// WorkbenchReceivableFilter 是本人应收未结项的服务端分页参数。
type WorkbenchReceivableFilter struct {
	Page, PageSize int
}

// WorkbenchRepo 是工作台读模型的仓储接口；实现必须保证：
// 门禁为假时不查询也不返回提成金额模块；不同组织本位币不合计；
// 全部查询只读且按上限有界。
type WorkbenchRepo interface {
	GetOverview(context.Context, WorkbenchScope) (*WorkbenchOverview, error)
	ListMyReceivables(context.Context, WorkbenchScope, WorkbenchReceivableFilter) (*PagedList[*WorkbenchMyReceivable], error)
	ListMyUnbilledFees(context.Context, WorkbenchScope, WorkbenchTodoFilter) (*PagedList[*WorkbenchUnbilledFee], error)
	ListMyOpenAbnormalCases(context.Context, WorkbenchScope, WorkbenchTodoFilter) (*PagedList[*WorkbenchOpenAbnormalCase], error)
	ListMyRecentOrders(context.Context, WorkbenchScope, WorkbenchOrderFilter) (*PagedList[*WorkbenchRecentOrder], error)
}

// WorkbenchUsecase 工作台读模型用例：只做主体校验、过滤校验与只读委托，
// 不承担写路径。
type WorkbenchUsecase struct {
	repo WorkbenchRepo
}

func NewWorkbenchUsecase(repo WorkbenchRepo) *WorkbenchUsecase {
	return &WorkbenchUsecase{repo: repo}
}

// GetOverview 返回当前主体在当前工作区组织的工作台聚合。
func (u *WorkbenchUsecase) GetOverview(ctx context.Context, scope WorkbenchScope) (*WorkbenchOverview, error) {
	if !validWorkbenchScope(scope) {
		return nil, ErrWorkbenchInvalid
	}
	return u.repo.GetOverview(ctx, scope)
}

// ListMyReceivables 返回与本人提成归属相关的已确认应收未结项分页。
func (u *WorkbenchUsecase) ListMyReceivables(ctx context.Context, scope WorkbenchScope, f WorkbenchReceivableFilter) (*PagedList[*WorkbenchMyReceivable], error) {
	if !validWorkbenchScope(scope) || !ValidListPagination(f.Page, f.PageSize) {
		return nil, ErrWorkbenchInvalid
	}
	return u.repo.ListMyReceivables(ctx, scope, f)
}

// ListMyRecentOrders 返回本人真实协作的近期四类订单分页。
func (u *WorkbenchUsecase) ListMyRecentOrders(ctx context.Context, scope WorkbenchScope, f WorkbenchOrderFilter) (*PagedList[*WorkbenchRecentOrder], error) {
	if !validWorkbenchScope(scope) || !ValidListPagination(f.Page, f.PageSize) {
		return nil, ErrWorkbenchInvalid
	}
	return u.repo.ListMyRecentOrders(ctx, scope, f)
}

// WorkbenchTodoFilter 是作业待办的统一分页参数。
type WorkbenchTodoFilter struct{ Page, PageSize int }

// WorkbenchTodoOrder 承载待办所属订单的最小摘要及当前业务状态。
type WorkbenchTodoOrder struct {
	OrderID                             uuid.UUID
	OrderNo, BusinessType, CustomerName string
	OrderLocked                         bool
	TerminationStatus, ClosureStatus    string
}

// WorkbenchUnbilledFee 投影单笔仍需记账费用，金额保留原币精度。
type WorkbenchUnbilledFee struct {
	WorkbenchTodoOrder
	FeeID                                  uuid.UUID
	Direction                              OrderFeeDirection
	FeeName, SettlementPartyName, Currency string
	TotalAmount                            decimal.Decimal
	CreatedAt                              time.Time
	HasPendingChange                       bool
	BlockedReasons                         []string
}

// WorkbenchOpenAbnormalCase 投影进行中异常，停用类型仍保留可读名称。
type WorkbenchOpenAbnormalCase struct {
	WorkbenchTodoOrder
	ID, AbnormalCaseID         uuid.UUID
	AbnormalCaseName           string
	MarkedAt                   time.Time
	BusinessWriteBlockedReason string
}

func (u *WorkbenchUsecase) ListMyUnbilledFees(ctx context.Context, scope WorkbenchScope, f WorkbenchTodoFilter) (*PagedList[*WorkbenchUnbilledFee], error) {
	if !validWorkbenchScope(scope) || !ValidListPagination(f.Page, f.PageSize) {
		return nil, ErrWorkbenchInvalid
	}
	return u.repo.ListMyUnbilledFees(ctx, scope, f)
}

func (u *WorkbenchUsecase) ListMyOpenAbnormalCases(ctx context.Context, scope WorkbenchScope, f WorkbenchTodoFilter) (*PagedList[*WorkbenchOpenAbnormalCase], error) {
	if !validWorkbenchScope(scope) || !ValidListPagination(f.Page, f.PageSize) {
		return nil, ErrWorkbenchInvalid
	}
	return u.repo.ListMyOpenAbnormalCases(ctx, scope, f)
}
