package data

import (
	"context"
	"strconv"

	"github.com/go-kratos/kratos/v3/errors"

	entsql "entgo.io/ent/dialect/sql"
	"github.com/google/uuid"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"

	applicationent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecommissionapplication"
	applicationline "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecommissionapplicationline"

	organizationent "github.com/roncin/roncin-go-admin/server/internal/data/ent/organization"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/predicate"
	user "github.com/roncin/roncin-go-admin/server/internal/data/ent/user"
)

type financeCommissionApplicationRepo struct{ data *Data }

func NewFinanceCommissionApplicationRepo(data *Data) biz.FinanceCommissionApplicationRepo {
	return &financeCommissionApplicationRepo{data: data}
}

// ListMyApplications 返回本人申请历史分页：组织 + 员工固定在查询条件中，
// 按提交时间倒序稳定排序。
func (r *financeCommissionApplicationRepo) ListMyApplications(ctx context.Context, scope biz.WorkbenchScope, filter biz.WorkbenchApplicationFilter) (*biz.PagedList[*biz.FinanceCommissionApplication], error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	predicates := []predicate.FinanceCommissionApplication{
		applicationent.OrganizationIDEQ(scope.OrganizationID),
		applicationent.EmployeeIDEQ(scope.UserID),
	}
	if filter.Status != "" {
		predicates = append(predicates, applicationent.StatusEQ(applicationent.Status(filter.Status)))
	}
	query := client.FinanceCommissionApplication.Query().Where(predicates...)
	return paginate(ctx, func(ctx context.Context) (int, error) {
		return query.Clone().Count(ctx)
	}, func(ctx context.Context, offset, limit int) ([]*ent.FinanceCommissionApplication, error) {
		return query.Order(
			applicationent.BySubmittedAt(entsql.OrderDesc()),
			applicationent.ByID(entsql.OrderDesc()),
		).Offset(offset).Limit(limit).All(ctx)
	}, filter.Page, filter.PageSize, infalliblePageConverter(financeCommissionApplicationToBiz))
}

// GetMyApplication 返回本人单张申请详情：查询同时限定组织与本人，他人或跨组织
// 申请按不存在处理，不泄露记录事实。
func (r *financeCommissionApplicationRepo) GetMyApplication(ctx context.Context, scope biz.WorkbenchScope, id uuid.UUID) (*biz.FinanceCommissionApplicationDetail, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	header, err := client.FinanceCommissionApplication.Query().Where(
		applicationent.IDEQ(id),
		applicationent.OrganizationIDEQ(scope.OrganizationID),
		applicationent.EmployeeIDEQ(scope.UserID),
	).Only(ctx)
	if err != nil {
		return nil, mapEntError(err, biz.ErrCommissionApplicationNotFound, nil)
	}
	lines, err := client.FinanceCommissionApplicationLine.Query().
		Where(applicationline.ApplicationIDEQ(id)).
		Order(applicationline.ByID()).
		All(ctx)
	if err != nil {
		return nil, err
	}
	detail := &biz.FinanceCommissionApplicationDetail{Application: financeCommissionApplicationToBiz(header), Lines: make([]*biz.FinanceCommissionApplicationLine, 0, len(lines))}
	for _, line := range lines {
		item, convertErr := financeCommissionApplicationLineToBiz(line)
		if convertErr != nil {
			return nil, convertErr
		}
		detail.Lines = append(detail.Lines, item)
	}
	return detail, nil
}

// fillApplicationDisplayNames 对范围校验后的申请批量解析员工、操作人和组织展示名。
func fillApplicationDisplayNames(ctx context.Context, client *ent.Client, items []*biz.FinanceCommissionApplication) error {
	if len(items) == 0 {
		return nil
	}
	userIDs := make([]uuid.UUID, 0, len(items))
	organizationIDs := make([]uuid.UUID, 0, len(items))
	seenOrganization := make(map[uuid.UUID]struct{}, len(items))
	for _, item := range items {
		userIDs = append(userIDs, item.EmployeeID, item.SubmittedBy)
		if item.DecidedBy != nil {
			userIDs = append(userIDs, *item.DecidedBy)
		}
		if item.PaidBy != nil {
			userIDs = append(userIDs, *item.PaidBy)
		}
		if _, exists := seenOrganization[item.OrganizationID]; !exists {
			seenOrganization[item.OrganizationID] = struct{}{}
			organizationIDs = append(organizationIDs, item.OrganizationID)
		}
	}
	users, err := client.User.Query().Where(user.IDIn(uniqueUUIDs(userIDs)...), user.IDNEQ(uuid.Nil)).
		Select(user.FieldID, user.FieldDisplayName).All(ctx)
	if err != nil {
		return err
	}
	nameByUser := make(map[uuid.UUID]string, len(users))
	for _, item := range users {
		nameByUser[item.ID] = item.DisplayName
	}
	organizations, err := client.Organization.Query().Where(organizationent.IDIn(organizationIDs...)).Select(organizationent.FieldID, organizationent.FieldName).All(ctx)
	if err != nil {
		return err
	}
	nameByOrganization := make(map[uuid.UUID]string, len(organizations))
	for _, item := range organizations {
		nameByOrganization[item.ID] = item.Name
	}
	for _, item := range items {
		item.EmployeeName = nameByUser[item.EmployeeID]
		item.OrganizationName = nameByOrganization[item.OrganizationID]
		item.SubmittedByName = nameByUser[item.SubmittedBy]
		if item.DecidedBy != nil {
			if name := nameByUser[*item.DecidedBy]; name != "" {
				item.DecidedByName = &name
			}
		}
		if item.PaidBy != nil {
			if name := nameByUser[*item.PaidBy]; name != "" {
				item.PaidByName = &name
			}
		}
	}
	return nil
}

// ListForOrganization 财务申请列表：组织范围显式来自 read 权限解析（跨组织
// 查询必须显式带组织过滤），按员工/状态/提交月过滤并服务端分页，按提交时间
// 倒序稳定排序；员工与组织展示名按页批量解析。
func (r *financeCommissionApplicationRepo) ListForOrganization(ctx context.Context, organizationIDs []uuid.UUID, filter biz.CommissionApplicationFinanceFilter) (*biz.PagedList[*biz.FinanceCommissionApplication], error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	query := commissionApplicationFinanceQuery(client, organizationIDs, filter)
	result, err := paginate(ctx, func(ctx context.Context) (int, error) {
		return query.Clone().Count(ctx)
	}, func(ctx context.Context, offset, limit int) ([]*ent.FinanceCommissionApplication, error) {
		return query.Order(
			applicationent.BySubmittedAt(entsql.OrderDesc()),
			applicationent.ByID(entsql.OrderDesc()),
		).Offset(offset).Limit(limit).All(ctx)
	}, filter.Page, filter.PageSize, infalliblePageConverter(financeCommissionApplicationToBiz))
	if err != nil {
		return nil, err
	}
	if err := fillApplicationDisplayNames(ctx, client, result.Items); err != nil {
		return nil, err
	}
	return result, nil
}

func commissionApplicationFinanceQuery(client *ent.Client, organizationIDs []uuid.UUID, filter biz.CommissionApplicationFinanceFilter) *ent.FinanceCommissionApplicationQuery {
	predicates := []predicate.FinanceCommissionApplication{applicationent.OrganizationIDIn(organizationIDs...)}
	if filter.EmployeeID != uuid.Nil {
		predicates = append(predicates, applicationent.EmployeeIDEQ(filter.EmployeeID))
	}
	if filter.Status != "" {
		predicates = append(predicates, applicationent.StatusEQ(applicationent.Status(filter.Status)))
	}
	if filter.ApplicationMonth != "" {
		predicates = append(predicates, applicationent.ApplicationMonthEQ(filter.ApplicationMonth))
	}
	return client.FinanceCommissionApplication.Query().Where(predicates...)
}

func (r *financeCommissionApplicationRepo) Export(ctx context.Context, organizationID, actorID uuid.UUID, filter biz.CommissionApplicationFinanceFilter) ([]*biz.FinanceCommissionApplication, error) {
	const limit = 10000
	var items []*biz.FinanceCommissionApplication
	err := r.data.withReadSnapshot(ctx, func(readCtx context.Context) error {
		client, err := r.data.client(readCtx)
		if err != nil {
			return err
		}
		rows, err := commissionApplicationFinanceQuery(client, []uuid.UUID{organizationID}, filter).
			Order(applicationent.BySubmittedAt(entsql.OrderDesc()), applicationent.ByID(entsql.OrderDesc())).
			Limit(limit + 1).All(readCtx)
		if err != nil {
			return err
		}
		if len(rows) > limit {
			return errors.BadRequest("FINANCE_COMMISSION_APPLICATION_EXPORT_LIMIT", "提成申请导出超过10000行，请缩小筛选范围")
		}
		items = make([]*biz.FinanceCommissionApplication, 0, len(rows))
		for _, row := range rows {
			items = append(items, financeCommissionApplicationToBiz(row))
		}
		return fillApplicationDisplayNames(readCtx, client, items)
	})
	if err != nil {
		return nil, err
	}
	details := map[string]string{"row_count": strconv.Itoa(len(items)), "application_month": filter.ApplicationMonth, "status": string(filter.Status)}
	if filter.EmployeeID != uuid.Nil {
		details["employee_id"] = filter.EmployeeID.String()
	}
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	if err := writeAudit(ctx, client.AuditLog, &biz.AuditEvent{
		OrganizationID: &organizationID, UserID: &actorID, ResourceType: "finance_commission_application",
		Action: "finance.commission_application.export", Result: "success", Details: details,
	}); err != nil {
		return nil, err
	}
	return items, nil
}

// GetForOrganization 财务申请详情包含申请头审计字段与明细快照；
// 查询同时限定组织范围，跨组织申请按不存在处理，不泄露记录事实。
func (r *financeCommissionApplicationRepo) GetForOrganization(ctx context.Context, organizationIDs []uuid.UUID, id uuid.UUID) (*biz.FinanceCommissionApplicationDetail, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	header, err := client.FinanceCommissionApplication.Query().Where(
		applicationent.IDEQ(id),
		applicationent.OrganizationIDIn(organizationIDs...),
	).Only(ctx)
	if err != nil {
		return nil, mapEntError(err, biz.ErrCommissionApplicationNotFound, nil)
	}
	lines, err := client.FinanceCommissionApplicationLine.Query().
		Where(applicationline.ApplicationIDEQ(id)).
		Order(applicationline.ByID()).
		All(ctx)
	if err != nil {
		return nil, err
	}
	detail := &biz.FinanceCommissionApplicationDetail{Application: financeCommissionApplicationToBiz(header), Lines: make([]*biz.FinanceCommissionApplicationLine, 0, len(lines))}
	for _, line := range lines {
		item, convertErr := financeCommissionApplicationLineToBiz(line)
		if convertErr != nil {
			return nil, convertErr
		}
		detail.Lines = append(detail.Lines, item)
	}
	if err := fillApplicationDisplayNames(ctx, client, []*biz.FinanceCommissionApplication{detail.Application}); err != nil {
		return nil, err
	}
	return detail, nil
}
