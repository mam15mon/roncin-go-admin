package data

import (
	"context"
	applicationent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecommissionapplication"
	manualent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecommissionmanualadjustment"

	entsql "entgo.io/ent/dialect/sql"
	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	bill "github.com/roncin/roncin-go-admin/server/internal/data/ent/financebill"
	billline "github.com/roncin/roncin-go-admin/server/internal/data/ent/financebillline"

	rule "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecommissionrule"
	assignment "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecommissionruleassignment"

	orderent "github.com/roncin/roncin-go-admin/server/internal/data/ent/order"
	attribution "github.com/roncin/roncin-go-admin/server/internal/data/ent/ordercommissionattribution"
	fee "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfee"
	correctionent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfeecorrectionrequest"
	orderpersonnelent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderpersonnel"
	organizationent "github.com/roncin/roncin-go-admin/server/internal/data/ent/organization"
	partnerent "github.com/roncin/roncin-go-admin/server/internal/data/ent/partner"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/predicate"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/user"
)

// workbenchRepo 工作台读模型仓储：全部查询只读、限定当前工作区组织与当前用户，
// 并按固定上限有界返回。门禁为假时不查询也不返回提成金额模块；不同组织本位币
// 不合计（Overview 与明细只服务单一当前组织）。本文件不写任何业务数据，也
// 不复用写路径事务。
type workbenchRepo struct{ data *Data }

func NewWorkbenchRepo(data *Data) biz.WorkbenchRepo { return &workbenchRepo{data: data} }

// workbenchStatusAmountRow 是提成/调整按状态分桶的数据库侧聚合行。
type workbenchStatusAmountRow struct {
	Status string `json:"status"`
	Count  int    `json:"count"`
	Total  string `json:"total"`
}

// GetOverview 聚合模块门禁、本人近期订单、活跃订单与临期航期、作业待办及财务审批摘要。
func (r *workbenchRepo) GetOverview(ctx context.Context, scope biz.WorkbenchScope) (*biz.WorkbenchOverview, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	overview := &biz.WorkbenchOverview{}

	organization, err := client.Organization.Query().
		Where(organizationent.IDEQ(scope.OrganizationID)).
		Select(organizationent.FieldID, organizationent.FieldKind, organizationent.FieldBaseCurrency).
		Only(ctx)
	if err != nil {
		return nil, err
	}
	if organization.Kind != organizationent.KindSystem && organization.BaseCurrency != nil {
		overview.BaseCurrency = *organization.BaseCurrency
	}

	facts, err := r.workbenchEligibilityFacts(ctx, client, scope)
	if err != nil {
		return nil, err
	}
	eligible, nextEffectiveDate := biz.ResolveWorkbenchEligibility(facts, scope.Today)
	overview.Eligible = eligible
	overview.NextEffectiveDate = nextEffectiveDate

	// 近期订单、订单态势与作业待办共用本人协作、当前组织且有权读取的订单 ID。
	myOrderIDs, err := r.workbenchMyOrderIDs(ctx, client, scope)
	if err != nil {
		return nil, err
	}
	recentOrders, err := r.workbenchRecentOrders(ctx, client, scope, myOrderIDs, biz.WorkbenchOverviewRecentOrderLimit)
	if err != nil {
		return nil, err
	}
	overview.RecentOrders = recentOrders

	overview.OrderOverview, err = r.workbenchOrderOverview(ctx, client, scope, myOrderIDs)
	if err != nil {
		return nil, err
	}

	todos, err := r.workbenchTodoSummary(ctx, client, scope, myOrderIDs)
	if err != nil {
		return nil, err
	}
	overview.Todos = *todos

	// 财务/审批摘要按权限与实时资格返回：无任何财务能力时字段为缺省值，
	// 前端依据 can_read_commission、can_manage_commission 与计数决定是否出现卡片。
	finance, err := r.workbenchFinanceSummary(ctx, client, scope)
	if err != nil {
		return nil, err
	}
	overview.Finance = finance

	return overview, nil
}

// workbenchEligibilityFacts 读取门禁原始事实：本人未取消、方案启用且实际区间
// 尚未结束的分配段，以及本人非取消历史提成单与调整单存在性。分配段查询有界
// （单员工可见方案数量受 200 上限约束），历史存在性由数据库 EXISTS 完成。
func (r *workbenchRepo) workbenchEligibilityFacts(ctx context.Context, client *ent.Client, scope biz.WorkbenchScope) (biz.WorkbenchEligibilityFacts, error) {
	facts := biz.WorkbenchEligibilityFacts{}
	segments, err := client.FinanceCommissionRuleAssignment.Query().
		Where(
			assignment.OrganizationIDEQ(scope.OrganizationID),
			assignment.EmployeeIDEQ(scope.UserID),
			assignment.CancelledAtIsNil(),
			// 分配段自身尚未结束：终点为空（正无穷）或不早于业务日期。
			assignment.Or(assignment.EffectiveToIsNil(), assignment.EffectiveToGTE(scope.Today)),
			assignment.HasRuleWith(
				rule.EnabledEQ(true),
				rule.Or(rule.EffectiveToIsNil(), rule.EffectiveToGTE(scope.Today)),
			),
		).
		WithRule().
		Order(assignment.ByEffectiveFrom(), assignment.ByID()).
		Limit(biz.MaxListPageSize).
		All(ctx)
	if err != nil {
		return facts, err
	}
	for _, segment := range segments {
		ruleItem := segment.Edges.Rule
		window, ok := biz.WorkbenchActualAssignmentWindow(
			ruleItem.Enabled,
			optionalStringValue(ruleItem.EffectiveFrom), optionalStringValue(ruleItem.EffectiveTo),
			segment.EffectiveFrom, optionalStringValue(segment.EffectiveTo),
		)
		if ok {
			facts.ActiveWindows = append(facts.ActiveWindows, window)
		}
	}
	facts.HasCommissionHistory, err = client.FinanceCommissionApplication.Query().Where(
		applicationent.OrganizationIDEQ(scope.OrganizationID), applicationent.EmployeeIDEQ(scope.UserID),
	).Exist(ctx)
	if err != nil {
		return facts, err
	}
	facts.HasAdjustmentHistory, err = client.FinanceCommissionManualAdjustment.Query().Where(
		manualent.OrganizationIDEQ(scope.OrganizationID), manualent.EmployeeIDEQ(scope.UserID),
	).Exist(ctx)
	return facts, err
}

func workbenchAttributedOrderPredicate(scope biz.WorkbenchScope) predicate.Order {
	return orderent.And(
		orderent.HasCommissionAttributionsWith(attribution.EmployeeIDEQ(scope.UserID)),
		orderent.HasFeesWith(
			fee.DirectionEQ(fee.DirectionRECEIVABLE),
			fee.BaseCurrencyAmountGT("0"),
		),
	)
}

// workbenchEstimatedOpportunity 汇总「预计可计提」机会：候选来源为本人有提成
// 归属、且来源条件与现有计提引擎一致的有效应收核销/对冲单；逐来源按阶段 C 的
// 解析口径（来源归属日期唯一命中本人对应身份的已启用方案与未取消分配）试算，
// 已存在本人对应身份有效提成的来源不再是机会。扫描有界：超出上限的来源不参与
// 金额合计，只以 HasMore 标记为不完整下界。

// 逐来源按既有计提口径试算；解析失败、来源不可计算等「无可靠估算条件」的
// 组合静默跳过，其余错误原样外传。

// workbenchHasActiveCommission 判断本人对应身份在该来源上是否已有非取消提成单。

// workbenchMyOrderIDs 解析「本人真实协作 ∩ 当前组织」的订单 ID 集合：先按
// user_id + organization_id 索引取协作人员行的 order_id，再以订单主键批量定位
// 组织内订单。两步均为 order_id / 主键驱动的精确扫描，等价于原先
// `orders ⨝ order_personnels` 半连接的语义；不依赖统计信息即可避免半连接在
// 基数误估（估计数行、实际数百行）下退化成十万次量级的 Join Filter 拒绝。
// 返回 ID 已按协作人员行去重，顺序不稳定，调用方须显式排序。
func (r *workbenchRepo) workbenchMyOrderIDs(ctx context.Context, client *ent.Client, scope biz.WorkbenchScope) ([]uuid.UUID, error) {
	if len(scope.ReadableOrderBusinessTypes) == 0 {
		return []uuid.UUID{}, nil
	}
	readableTypes := make([]orderent.BusinessType, 0, len(scope.ReadableOrderBusinessTypes))
	for _, businessType := range scope.ReadableOrderBusinessTypes {
		if businessType == biz.OrderBusinessSE || businessType == biz.OrderBusinessSI || businessType == biz.OrderBusinessAE || businessType == biz.OrderBusinessAI {
			readableTypes = append(readableTypes, orderent.BusinessType(businessType))
		}
	}
	var rawIDs []string
	if err := client.OrderPersonnel.Query().
		Where(
			orderpersonnelent.UserIDEQ(scope.UserID),
			orderpersonnelent.OrganizationIDEQ(scope.OrganizationID),
		).
		Select(orderpersonnelent.FieldOrderID).
		Scan(ctx, &rawIDs); err != nil {
		return nil, err
	}
	if len(rawIDs) == 0 {
		return []uuid.UUID{}, nil
	}
	seen := make(map[uuid.UUID]struct{}, len(rawIDs))
	collaborated := make([]uuid.UUID, 0, len(rawIDs))
	for _, raw := range rawIDs {
		parsed, parseErr := uuid.Parse(raw)
		if parseErr != nil {
			return nil, parseErr
		}
		if _, exists := seen[parsed]; exists {
			continue
		}
		seen[parsed] = struct{}{}
		collaborated = append(collaborated, parsed)
	}
	orders, err := client.Order.Query().
		Where(orderent.IDIn(collaborated...), orderent.OrganizationIDEQ(scope.OrganizationID), orderent.BusinessTypeIn(readableTypes...)).
		Select(orderent.FieldID).
		All(ctx)
	if err != nil {
		return nil, err
	}
	if len(orders) == 0 {
		return []uuid.UUID{}, nil
	}
	orderIDs := make([]uuid.UUID, 0, len(orders))
	for _, item := range orders {
		orderIDs = append(orderIDs, item.ID)
	}
	return orderIDs, nil
}

type workbenchOrderOverviewRow struct {
	biz.WorkbenchScheduleReminder
	ActiveOrderCount      int
	UnlockedOrderCount    int
	UpcomingScheduleCount int
}

// workbenchOrderOverview 在同一次读取中聚合活跃订单计数和临期航期，提醒只返回前八条。
func (r *workbenchRepo) workbenchOrderOverview(ctx context.Context, client *ent.Client, scope biz.WorkbenchScope, myOrderIDs []uuid.UUID) (biz.WorkbenchOrderOverview, error) {
	result := biz.WorkbenchOrderOverview{UpcomingSchedules: []biz.WorkbenchScheduleReminder{}}
	if len(myOrderIDs) == 0 {
		return result, nil
	}
	from, through, err := biz.WorkbenchUpcomingScheduleRange(scope.Today)
	if err != nil {
		return result, err
	}
	query := `WITH active_orders AS (
 SELECT o.id, o.order_no, o.business_type, o.customer_id, o.flow_status, o.locked_at,
        CASE o.trade_direction WHEN 'export' THEN 'ETD' WHEN 'import' THEN 'ETA' END AS schedule_kind,
        ` + reportBusinessDateSQL() + ` AS schedule_date
 FROM orders o
 WHERE o.organization_id = $1 AND o.id = ANY($2::uuid[])
   AND o.closure_status = 'OPEN' AND o.termination_status = 'ACTIVE'
), counts AS (
 SELECT COUNT(*) AS active_count, COUNT(*) FILTER (WHERE locked_at IS NULL) AS unlocked_count
 FROM active_orders
), upcoming AS (
 SELECT id, order_no, business_type, customer_id, flow_status, schedule_kind, schedule_date,
        COUNT(*) OVER () AS upcoming_count
 FROM active_orders
 WHERE schedule_date BETWEEN $3 AND $4
 ORDER BY schedule_date, order_no, id
 LIMIT $5
)
SELECT counts.active_count AS activeordercount, counts.unlocked_count AS unlockedordercount,
       COALESCE(u.upcoming_count, 0) AS upcomingschedulecount, u.id AS orderid, u.order_no AS orderno,
       u.business_type AS businesstype, p.legal_name AS customername, u.flow_status AS flowstatus,
       u.schedule_kind AS schedulekind, u.schedule_date AS scheduledate
FROM counts LEFT JOIN upcoming u ON TRUE
LEFT JOIN partners p ON p.id = u.customer_id AND p.organization_id = $1
ORDER BY u.schedule_date, u.order_no, u.id`
	rows, err := financeReportScan[workbenchOrderOverviewRow](ctx, client, query,
		[]any{scope.OrganizationID, myOrderIDs, from, through, biz.WorkbenchUpcomingScheduleLimit})
	if err != nil {
		return result, err
	}
	// counts 至少返回一行，即使没有匹配的临期航期。
	result.ActiveOrderCount = rows[0].ActiveOrderCount
	result.UnlockedOrderCount = rows[0].UnlockedOrderCount
	result.UpcomingScheduleCount = rows[0].UpcomingScheduleCount
	for _, row := range rows {
		if row.ScheduleDate == "" {
			break
		}
		reminder := row.WorkbenchScheduleReminder
		reminder.DaysUntil, err = biz.WorkbenchScheduleDaysUntil(from, reminder.ScheduleDate)
		if err != nil {
			return result, err
		}
		result.UpcomingSchedules = append(result.UpcomingSchedules, reminder)
	}
	return result, nil
}

// workbenchRecentOrders 查询本人真实协作且有权读取的近期四类订单（OrderPersonnel 归属）。
func (r *workbenchRepo) workbenchRecentOrders(ctx context.Context, client *ent.Client, scope biz.WorkbenchScope, myOrderIDs []uuid.UUID, limit int) ([]*biz.WorkbenchRecentOrder, error) {
	if len(myOrderIDs) == 0 {
		return []*biz.WorkbenchRecentOrder{}, nil
	}
	items, err := r.workbenchRecentOrderQuery(client, scope, myOrderIDs).Limit(limit).All(ctx)
	if err != nil {
		return nil, err
	}
	result := make([]*biz.WorkbenchRecentOrder, 0, len(items))
	for _, item := range items {
		result = append(result, workbenchRecentOrderToBiz(item))
	}
	return result, nil
}

// workbenchRecentOrderQuery 是本人有权读取四类订单的基础查询：本人协作订单 ID
// 集合内的当前组织 SE/SI/AE/AI 订单；按创建时间倒序稳定排序。
func (r *workbenchRepo) workbenchRecentOrderQuery(client *ent.Client, scope biz.WorkbenchScope, myOrderIDs []uuid.UUID) *ent.OrderQuery {
	return client.Order.Query().Where(
		orderent.IDIn(myOrderIDs...),
		orderent.OrganizationIDEQ(scope.OrganizationID),
		orderent.BusinessTypeIn(orderent.BusinessTypeSE, orderent.BusinessTypeSI, orderent.BusinessTypeAE, orderent.BusinessTypeAI),
	).WithCustomer(func(query *ent.PartnerQuery) {
		query.Select(partnerent.FieldID, partnerent.FieldLegalName)
	}).Order(orderent.ByCreatedAt(entsql.OrderDesc()), orderent.ByID(entsql.OrderDesc()))
}

func workbenchRecentOrderToBiz(item *ent.Order) *biz.WorkbenchRecentOrder {
	customerName := ""
	if item.Edges.Customer != nil {
		customerName = item.Edges.Customer.LegalName
	}
	return &biz.WorkbenchRecentOrder{
		OrderID:           item.ID,
		OrderNo:           item.OrderNo,
		BusinessType:      string(item.BusinessType),
		CustomerName:      customerName,
		FlowStatus:        string(item.FlowStatus),
		TerminationStatus: string(item.TerminationStatus),
		OrderDate:         item.OrderDate,
		CreatedAt:         item.CreatedAt,
	}
}

// workbenchTodoSummary 统计本人协作订单上的可靠作业待办：未建账费用与未解决异常。
// 两条计数均由 order_id + status 复合索引驱动，语义等价于「订单在当前组织且
// 本人存在于协作人员」，order_id 集合由 workbenchMyOrderIDs 统一解析。
func (r *workbenchRepo) workbenchTodoSummary(ctx context.Context, client *ent.Client, scope biz.WorkbenchScope, myOrderIDs []uuid.UUID) (*biz.WorkbenchTodoSummary, error) {
	summary := &biz.WorkbenchTodoSummary{}
	if len(myOrderIDs) == 0 {
		return summary, nil
	}
	if len(scope.ReadableFeeBusinessTypes) > 0 {
		count, err := workbenchUnbilledFeeQuery(client, scope, myOrderIDs).Count(ctx)
		if err != nil {
			return nil, err
		}
		summary.UnbilledFeeCount = count
	}
	if len(scope.ReadableAbnormalBusinessTypes) > 0 {
		count, err := workbenchOpenAbnormalQuery(client, scope, myOrderIDs).Count(ctx)
		if err != nil {
			return nil, err
		}
		summary.OpenAbnormalCount = count
	}
	return summary, nil
}

// workbenchFinanceSummary 聚合财务提成/冲减摘要与费用更正审批待办：
//   - 提成/冲减计数仅在当前用户对当前组织具备 commission.read 时查询；
//   - 更正审批逐单复用人工审核锁的实时授权谓词；
//   - 扫描有界：PENDING 候选超过上限时计数仅为下界并置 truncated。
func (r *workbenchRepo) workbenchFinanceSummary(ctx context.Context, client *ent.Client, scope biz.WorkbenchScope) (*biz.WorkbenchFinanceSummary, error) {
	summary := &biz.WorkbenchFinanceSummary{
		CanReadCommission:   scope.CommissionReadable,
		CanManageCommission: scope.CommissionManageable,
	}
	if scope.CommissionReadable {
		count, err := client.FinanceCommissionApplication.Query().Where(applicationent.OrganizationIDEQ(scope.OrganizationID), applicationent.StatusEQ(applicationent.StatusPENDING_REVIEW)).Count(ctx)
		if err != nil {
			return nil, err
		}
		summary.PendingCommissionApplicationCount = count
	}

	requests, err := client.OrderFeeCorrectionRequest.Query().Where(
		correctionent.OrganizationIDEQ(scope.OrganizationID),
		correctionent.StatusEQ(correctionent.StatusPENDING),
	).WithOrder().WithRequestedByUser(func(query *ent.UserQuery) {
		query.Select(user.FieldID, user.FieldDisplayName)
	}).Order(correctionent.ByRequestedAt(entsql.OrderDesc()), correctionent.ByID(entsql.OrderDesc())).
		Limit(biz.WorkbenchCorrectionScanLimit + 1).All(ctx)
	if err != nil {
		return nil, err
	}
	truncated := len(requests) > biz.WorkbenchCorrectionScanLimit
	if truncated {
		requests = requests[:biz.WorkbenchCorrectionScanLimit]
	}
	for _, requestItem := range requests {
		if requestItem.Edges.Order == nil {
			continue
		}
		qualified, err := hasOrderReviewPermission(ctx, client, scope.OrganizationID, requestItem.OrderID, scope.UserID, false)
		if err != nil {
			return nil, err
		}
		if !qualified {
			continue
		}
		summary.PendingCorrectionApprovalCount++
		if len(summary.PendingCorrectionApprovals) < biz.WorkbenchCorrectionItemLimit {
			value, err := correctionRequestToBiz(requestItem)
			if err != nil {
				return nil, err
			}
			feeValue := value.After
			if feeValue == nil {
				feeValue = value.Before
			}
			if feeValue == nil {
				return nil, biz.ErrFeeCorrectionInvalid
			}
			summary.PendingCorrectionApprovals = append(summary.PendingCorrectionApprovals, &biz.WorkbenchCorrectionApprovalItem{
				RequestID:       requestItem.ID,
				OrderID:         requestItem.OrderID,
				OrderNo:         requestItem.Edges.Order.OrderNo,
				BusinessType:    string(requestItem.Edges.Order.BusinessType),
				FeeCode:         feeValue.FeeCode,
				FeeName:         feeValue.FeeName,
				Currency:        feeValue.Currency,
				Amount:          feeValue.TotalAmount,
				Reason:          requestItem.Reason,
				RequestedByName: workbenchDisplayName(requestItem.Edges.RequestedByUser),
				RequestedAt:     requestItem.RequestedAt,
			})
		}
	}
	summary.CorrectionApprovalsTruncated = truncated
	return summary, nil
}

func workbenchDisplayName(item *ent.User) string {
	if item == nil {
		return ""
	}
	return item.DisplayName
}

// ListMyCommissions 返回本人提成单与调整明细分页：组织 + 本人固定在查询条件中，
// 状态与归属日期过滤在数据库侧完成；按归属日期与创建时间倒序稳定排序。

// ListMyReceivables 返回与本人提成归属相关的已确认应收未结项分页：
// 未结谓词与账单台账共用同一 SQL 口径；未结余额、逾期天数经与账单列表相同的
// 富化方法计算，保证「工作台显示未结清、台账可核销」两侧一致。
func (r *workbenchRepo) ListMyReceivables(ctx context.Context, scope biz.WorkbenchScope, f biz.WorkbenchReceivableFilter) (*biz.PagedList[*biz.WorkbenchMyReceivable], error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	predicates := []predicate.FinanceBill{
		bill.OrganizationIDEQ(scope.OrganizationID),
		bill.DirectionEQ(bill.DirectionRECEIVABLE),
		billUnsettledPredicate(),
		bill.HasLinesWith(billline.ActiveEQ(true), billline.HasOrderWith(
			orderent.HasCommissionAttributionsWith(attribution.EmployeeIDEQ(scope.UserID)),
		)),
	}
	query := client.FinanceBill.Query().Where(predicates...)
	return paginate(ctx, func(ctx context.Context) (int, error) {
		return query.Clone().Count(ctx)
	}, func(ctx context.Context, offset, limit int) ([]*ent.FinanceBill, error) {
		return query.Order(
			bill.ByBillDate(entsql.OrderDesc()),
			bill.ByCreatedAt(entsql.OrderDesc()),
			bill.ByID(entsql.OrderDesc()),
		).Offset(offset).Limit(limit).All(ctx)
	}, f.Page, f.PageSize, func(item *ent.FinanceBill) (*biz.WorkbenchMyReceivable, error) {
		return r.workbenchMyReceivableToBiz(ctx, item, scope)
	})
}

// workbenchMyReceivableToBiz 单条转换并复用账单仓储的核销/对冲富化口径：
// 未结余额 = 总额 - 有效核销 - 有效对冲（负值钳零），逾期天数按业务日期计算。
func (r *workbenchRepo) workbenchMyReceivableToBiz(ctx context.Context, item *ent.FinanceBill, scope biz.WorkbenchScope) (*biz.WorkbenchMyReceivable, error) {
	totalAmount, err := decimalOf(item.TotalAmount)
	if err != nil {
		return nil, err
	}
	projected := &biz.FinanceBill{
		ID:                  item.ID,
		BillNo:              item.BillNo,
		Direction:           biz.OrderFeeDirection(item.Direction),
		SettlementPartyName: item.SettlementPartyName,
		Currency:            item.Currency,
		TotalAmount:         totalAmount,
		BillDate:            item.BillDate,
		DueDate:             item.DueDate,
	}
	if enrichErr := (&financeBillRepo{data: r.data}).enrichVerificationAmounts(ctx, []*biz.FinanceBill{projected}, scope.Today); enrichErr != nil {
		return nil, enrichErr
	}
	return &biz.WorkbenchMyReceivable{
		BillID:              item.ID,
		BillNo:              item.BillNo,
		SettlementPartyName: item.SettlementPartyName,
		Currency:            item.Currency,
		TotalAmount:         projected.TotalAmount,
		UnverifiedAmount:    projected.UnverifiedAmount,
		BillDate:            &item.BillDate,
		DueDate:             item.DueDate,
		OverdueDays:         projected.OverdueDays,
	}, nil
}

// ListMyRecentOrders 返回本人真实协作且有权读取的近期四类订单分页。
func (r *workbenchRepo) ListMyRecentOrders(ctx context.Context, scope biz.WorkbenchScope, f biz.WorkbenchOrderFilter) (*biz.PagedList[*biz.WorkbenchRecentOrder], error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	myOrderIDs, err := r.workbenchMyOrderIDs(ctx, client, scope)
	if err != nil {
		return nil, err
	}
	if len(myOrderIDs) == 0 {
		return &biz.PagedList[*biz.WorkbenchRecentOrder]{Items: []*biz.WorkbenchRecentOrder{}, Page: f.Page, PageSize: f.PageSize}, nil
	}
	query := r.workbenchRecentOrderQuery(client, scope, myOrderIDs)
	return paginate(ctx, func(ctx context.Context) (int, error) {
		return client.Order.Query().Where(
			orderent.IDIn(myOrderIDs...),
			orderent.OrganizationIDEQ(scope.OrganizationID),
			orderent.BusinessTypeIn(orderent.BusinessTypeSE, orderent.BusinessTypeSI, orderent.BusinessTypeAE, orderent.BusinessTypeAI),
		).Count(ctx)
	}, func(ctx context.Context, offset, limit int) ([]*ent.Order, error) {
		return query.Offset(offset).Limit(limit).All(ctx)
	}, f.Page, f.PageSize, infalliblePageConverter(workbenchRecentOrderToBiz))
}
