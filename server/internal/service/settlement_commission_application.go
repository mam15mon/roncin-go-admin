package service

import (
	"context"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	v1 "github.com/roncin/roncin-go-admin/server/api/finance/v1"
	"github.com/roncin/roncin-go-admin/server/internal/access"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
)

// 月度提成申请的财务侧接口：列表、详情下钻与整单批准/驳回。Service 只做 DTO
// 转换与主体/权限解析——组织范围一律由 system.finance.commission.read/manage
// 实时解析后显式传入领域层，跨组织查询必须显式带组织过滤；决策人取自当前会话，
// 不接受客户端改写员工、组织或金额。锁序、版本门禁与整批确认事务由领域层承担。

// ListCommissionApplications 财务申请批次列表：按员工/状态/提交月过滤，服务端分页。
func (s *SettlementService) ListCommissionApplications(ctx context.Context, r *v1.ListCommissionApplicationsRequest) (*v1.ListCommissionApplicationsResponse, error) {
	return s.listCommissionApplications(ctx, r)
}

func (s *SettlementService) listCommissionApplications(ctx context.Context, r *v1.ListCommissionApplicationsRequest) (*v1.ListCommissionApplicationsResponse, error) {
	p, principalErr := biz.RequirePrincipal(ctx)
	if principalErr != nil {
		return nil, principalErr
	}
	page, pageSize, err := listPageValues(r.GetPage(), r.GetPageSize(), biz.ErrCommissionApplicationInvalid)
	if err != nil {
		return nil, err
	}
	filter, err := commissionApplicationFinanceFilter(r.GetEmployeeId(), r.Status, r.ApplicationMonth)
	if err != nil {
		return nil, err
	}
	filter.Page, filter.PageSize = page, pageSize
	organizationIDs, err := organizationIDsForRequestedOrganization(p, access.FinanceCommissionRead, false, r.OrganizationId)
	if err != nil {
		return nil, err
	}
	result, err := s.commissionApplicationUsecase.ListForOrganization(ctx, organizationIDs, filter)
	if err != nil {
		return nil, err
	}
	data := make([]*v1.FinanceCommissionApplication, 0, len(result.Items))
	for _, item := range result.Items {
		data = append(data, commissionApplicationToAPI(item))
	}
	return okList(ctx, &v1.ListCommissionApplicationsResponse{
		Data: data, Total: int64(result.Total),
		Page: int32(result.Page), PageSize: int32(result.PageSize),
	}), nil
}

// ExportCommissionApplications 导出当前公司与筛选条件匹配的申请。
func (s *SettlementService) ExportCommissionApplications(ctx context.Context, r *v1.ExportCommissionApplicationsRequest) (*v1.ExportCommissionApplicationsResponse, error) {
	p, err := biz.RequirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	orgs, err := organizationIDsForRequestedOrganization(p, access.FinanceCommissionExport, false, r.OrganizationId)
	if err != nil {
		return nil, err
	}
	if !p.CanOperateBusiness() || !uuidIn(p.Organization.ID, orgs) || (r.GetOrganizationId() != "" && orgs[0] != p.Organization.ID) {
		return nil, biz.ErrPermissionDenied
	}
	filter, err := commissionApplicationFinanceFilter(r.GetEmployeeId(), r.Status, r.ApplicationMonth)
	if err != nil {
		return nil, err
	}
	items, err := s.commissionApplicationUsecase.Export(ctx, p.Organization.ID, p.UserID, filter)
	if err != nil {
		return nil, err
	}
	data := make([]*v1.FinanceCommissionApplication, 0, len(items))
	for _, item := range items {
		data = append(data, commissionApplicationToAPI(item))
	}
	return ok(ctx, &v1.ExportCommissionApplicationsResponse{Data: data}), nil
}

func commissionApplicationFinanceFilter(employee string, status *v1.FinanceCommissionApplicationStatus, month *string) (biz.CommissionApplicationFinanceFilter, error) {
	filter := biz.CommissionApplicationFinanceFilter{
		Status:           commissionApplicationStatusFromAPI(status),
		ApplicationMonth: financeOptionalString(month),
	}
	if employee = strings.TrimSpace(employee); employee != "" {
		id, err := uuid.Parse(employee)
		if err != nil || id == uuid.Nil {
			return filter, biz.ErrCommissionApplicationInvalid
		}
		filter.EmployeeID = id
	}
	return filter, nil
}

// GetCommissionApplication 单张申请详情：申请头审计字段与明细快照下钻。
func (s *SettlementService) GetCommissionApplication(ctx context.Context, r *v1.GetCommissionApplicationRequest) (*v1.GetCommissionApplicationResponse, error) {
	p, principalErr := biz.RequirePrincipal(ctx)
	if principalErr != nil {
		return nil, principalErr
	}
	id, parseErr := uuid.Parse(strings.TrimSpace(r.GetId()))
	if parseErr != nil {
		return nil, biz.ErrCommissionApplicationInvalid
	}
	organizationIDs, scopeErr := organizationIDsForPermission(p, access.FinanceCommissionRead, false)
	if scopeErr != nil {
		return nil, scopeErr
	}
	detail, err := s.commissionApplicationUsecase.GetForOrganization(ctx, organizationIDs, id)
	if err != nil {
		return nil, err
	}
	return ok(ctx, &v1.GetCommissionApplicationResponse{Data: commissionApplicationDetailToAPI(detail)}), nil
}

// ApproveCommissionApplication 整单批准：expected_version 防并发审批；批准只
// 确认申请内提成计算结果，不代表付款；锁序与整批确认由领域层共享事务承担。
func (s *SettlementService) ApproveCommissionApplication(ctx context.Context, r *v1.ApproveCommissionApplicationRequest) (*v1.ApproveCommissionApplicationResponse, error) {
	p, id, err := commissionApplicationPrincipalAndID(ctx, r.GetId())
	if err != nil {
		return nil, err
	}
	organizationIDs, scopeErr := organizationIDsForPermission(p, access.FinanceCommissionManage, true)
	if scopeErr != nil {
		return nil, scopeErr
	}
	item, err := s.commissionApplicationUsecase.Approve(ctx, organizationIDs, p.UserID, id, r.GetExpectedVersion())
	if err != nil {
		return nil, err
	}
	return ok(ctx, &v1.ApproveCommissionApplicationResponse{Data: commissionApplicationToAPI(item)}), nil
}

// RejectCommissionApplication 整单驳回：原因必填；驳回后员工只能在原申请上重提。
func (s *SettlementService) RejectCommissionApplication(ctx context.Context, r *v1.RejectCommissionApplicationRequest) (*v1.RejectCommissionApplicationResponse, error) {
	p, id, err := commissionApplicationPrincipalAndID(ctx, r.GetId())
	if err != nil {
		return nil, err
	}
	organizationIDs, scopeErr := organizationIDsForPermission(p, access.FinanceCommissionManage, true)
	if scopeErr != nil {
		return nil, scopeErr
	}
	item, err := s.commissionApplicationUsecase.Reject(ctx, organizationIDs, p.UserID, id, r.GetExpectedVersion(), r.GetReason())
	if err != nil {
		return nil, err
	}
	return ok(ctx, &v1.RejectCommissionApplicationResponse{Data: commissionApplicationToAPI(item)}), nil
}

// commissionApplicationPrincipalAndID 解析会话主体与申请 ID：ID 非法返回参数错误。
func commissionApplicationPrincipalAndID(ctx context.Context, rawID string) (*biz.Principal, uuid.UUID, error) {
	p, principalErr := biz.RequirePrincipal(ctx)
	if principalErr != nil {
		return nil, uuid.Nil, principalErr
	}
	id, parseErr := uuid.Parse(strings.TrimSpace(rawID))
	if parseErr != nil {
		return nil, uuid.Nil, biz.ErrCommissionApplicationInvalid
	}
	return p, id, nil
}

func commissionApplicationStatusFromAPI(value *v1.FinanceCommissionApplicationStatus) biz.CommissionApplicationStatus {
	if value == nil {
		return ""
	}
	return biz.CommissionApplicationStatus(strings.TrimPrefix(value.String(), "FINANCE_COMMISSION_APPLICATION_STATUS_"))
}

func commissionApplicationStatusToAPI(value biz.CommissionApplicationStatus) v1.FinanceCommissionApplicationStatus {
	switch value {
	case biz.CommissionApplicationPendingReview:
		return v1.FinanceCommissionApplicationStatus_FINANCE_COMMISSION_APPLICATION_STATUS_PENDING_REVIEW
	case biz.CommissionApplicationRejected:
		return v1.FinanceCommissionApplicationStatus_FINANCE_COMMISSION_APPLICATION_STATUS_REJECTED
	case biz.CommissionApplicationPaid:
		return v1.FinanceCommissionApplicationStatus_FINANCE_COMMISSION_APPLICATION_STATUS_PAID
	case biz.CommissionApplicationApproved:
		return v1.FinanceCommissionApplicationStatus_FINANCE_COMMISSION_APPLICATION_STATUS_APPROVED
	default:
		return v1.FinanceCommissionApplicationStatus_FINANCE_COMMISSION_APPLICATION_STATUS_UNSPECIFIED
	}
}

func commissionApplicationToAPI(x *biz.FinanceCommissionApplication) *v1.FinanceCommissionApplication {
	if x == nil {
		return nil
	}
	return &v1.FinanceCommissionApplication{
		Id:                       x.ID.String(),
		ApplicationMonth:         x.ApplicationMonth,
		CoverageTo:               x.CoverageTo,
		Status:                   commissionApplicationStatusToAPI(x.Status),
		Version:                  x.Version,
		LineCount:                int32(x.LineCount),
		PaidAt:                   financeTime(x.PaidAt),
		PaidBy:                   uuidStringPtr(x.PaidBy),
		PaidByName:               x.PaidByName,
		BaseCurrency:             x.BaseCurrency,
		TotalCommissionAmount:    x.TotalCommissionAmount.StringFixed(8),
		TotalCnyCommissionAmount: x.TotalCNYCommissionAmount.StringFixed(8),
		EmployeeId:               x.EmployeeID.String(),
		EmployeeName:             x.EmployeeName,
		SubmittedAt:              x.SubmittedAt.UTC().Format(time.RFC3339),
		SubmittedBy:              x.SubmittedBy.String(),
		SubmittedByName:          x.SubmittedByName,
		DecidedAt:                financeTime(x.DecidedAt),
		DecidedBy:                uuidStringPtr(x.DecidedBy),
		DecidedByName:            x.DecidedByName,
		DecisionReason:           x.DecisionReason,
		OrganizationId:           x.OrganizationID.String(),
		OrganizationName:         x.OrganizationName,
		CreatedAt:                x.CreatedAt.UTC().Format(time.RFC3339),
		UpdatedAt:                x.UpdatedAt.UTC().Format(time.RFC3339),
	}
}

func commissionApplicationDetailToAPI(x *biz.FinanceCommissionApplicationDetail) *v1.FinanceCommissionApplicationDetail {
	if x == nil {
		return nil
	}
	lines := make([]*v1.FinanceCommissionApplicationLine, 0, len(x.Lines))
	for _, line := range x.Lines {
		lines = append(lines, commissionApplicationLineToAPI(line))
	}
	return &v1.FinanceCommissionApplicationDetail{Application: commissionApplicationToAPI(x.Application), Lines: lines}
}

func commissionApplicationLineToAPI(x *biz.FinanceCommissionApplicationLine) *v1.FinanceCommissionApplicationLine {
	if x == nil {
		return nil
	}
	row := &v1.FinanceCommissionApplicationLine{
		Id: x.ID.String(), ApplicationId: x.ApplicationID.String(),
		LineType: x.LineType, OrderId: uuidStringPtr(x.OrderID),
		ManualAdjustmentId: uuidStringPtr(x.ManualAdjustmentID),
		PersonnelRole:      string(x.PersonnelRole), BaseCurrency: x.BaseCurrency,
		CommissionAmount: x.CommissionAmount.StringFixed(8), CnyCommissionAmount: x.CNYCommissionAmount.StringFixed(8),
		CnyExchangeRate: x.CNYExchangeRate.StringFixed(8),
	}
	if !x.CreatedAt.IsZero() {
		row.CreatedAt = x.CreatedAt.UTC().Format(time.RFC3339)
	}
	if x.OrderID != nil {
		row.OrderNo, row.RulesSnapshot = &x.OrderNo, &x.RulesSnapshot
		row.CumulativeAmount = decimalTextPointer(x.CumulativeAmount)
		row.PreviouslyAppliedAmount = decimalTextPointer(x.PreviouslyAppliedAmount)
		row.ReceivableSnapshot = decimalTextPointer(x.ReceivableSnapshot)
		row.PayableSnapshot = decimalTextPointer(x.PayableSnapshot)
		row.RealizedRevenueSnapshot = decimalTextPointer(x.RealizedRevenueSnapshot)
	}
	if x.ManualAdjustmentID != nil {
		row.ManualReason = &x.ManualReason
	}
	return row
}

func decimalTextPointer(value decimal.Decimal) *string {
	result := value.StringFixed(8)
	return &result
}

func commissionEstimateToAPI(x *biz.CommissionEstimate) *v1.FinanceCommissionEstimate {
	lines := make([]*v1.FinanceCommissionApplicationLine, 0, len(x.Lines))
	for _, line := range x.Lines {
		lines = append(lines, commissionApplicationLineToAPI(line))
	}
	return &v1.FinanceCommissionEstimate{
		CoverageTo: x.CoverageTo, BaseCurrency: x.BaseCurrency, Lines: lines,
		TotalCommissionAmount:    x.TotalCommissionAmount.StringFixed(8),
		TotalCnyCommissionAmount: x.TotalCNYCommissionAmount.StringFixed(8),
	}
}

func (s *SettlementService) GetEmployeeCommissionEstimate(ctx context.Context, r *v1.GetEmployeeCommissionEstimateRequest) (*v1.GetEmployeeCommissionEstimateResponse, error) {
	p, employeeID, err := commissionApplicationPrincipalAndID(ctx, r.GetEmployeeId())
	if err != nil {
		return nil, err
	}
	organizationID := r.GetOrganizationId()
	orgs, err := organizationIDsForRequestedOrganization(p, access.FinanceCommissionRead, false, &organizationID)
	if err != nil {
		return nil, err
	}
	if len(orgs) != 1 {
		return nil, biz.ErrCommissionApplicationInvalid
	}
	estimate, err := s.commissionApplicationUsecase.EstimateForEmployee(ctx, orgs[0], employeeID, time.Now())
	if err != nil {
		return nil, err
	}
	return ok(ctx, &v1.GetEmployeeCommissionEstimateResponse{Data: commissionEstimateToAPI(estimate)}), nil
}

func (s *SettlementService) MarkCommissionApplicationsPaid(ctx context.Context, r *v1.MarkCommissionApplicationsPaidRequest) (*v1.MarkCommissionApplicationsPaidResponse, error) {
	p, err := biz.RequirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	orgs, err := organizationIDsForPermission(p, access.FinanceCommissionManage, true)
	if err != nil {
		return nil, err
	}
	if len(r.GetItems()) == 0 || len(r.GetItems()) > biz.MaxListPageSize {
		return nil, biz.ErrCommissionApplicationInvalid
	}
	versions := make(map[uuid.UUID]uint64, len(r.GetItems()))
	for _, item := range r.GetItems() {
		id, parseErr := uuid.Parse(item.GetId())
		if parseErr != nil || id == uuid.Nil || item.GetExpectedVersion() == 0 || versions[id] != 0 {
			return nil, biz.ErrCommissionApplicationInvalid
		}
		versions[id] = item.GetExpectedVersion()
	}
	if err := s.commissionApplicationUsecase.MarkPaid(ctx, orgs, p.UserID, versions); err != nil {
		return nil, err
	}
	return ok(ctx, &v1.MarkCommissionApplicationsPaidResponse{}), nil
}

func (s *SettlementService) ListCommissionManualAdjustments(ctx context.Context, r *v1.ListCommissionManualAdjustmentsRequest) (*v1.ListCommissionManualAdjustmentsResponse, error) {
	p, err := biz.RequirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	organization := r.GetOrganizationId()
	orgs, err := organizationIDsForRequestedOrganization(p, access.FinanceCommissionRead, false, &organization)
	if err != nil {
		return nil, err
	}
	page, size, err := listPageValues(r.GetPage(), r.GetPageSize(), biz.ErrCommissionApplicationInvalid)
	if err != nil {
		return nil, err
	}
	var employee uuid.UUID
	if r.GetEmployeeId() != "" {
		employee, err = uuid.Parse(r.GetEmployeeId())
		if err != nil || employee == uuid.Nil {
			return nil, biz.ErrCommissionApplicationInvalid
		}
	}
	items, total, err := s.commissionApplicationUsecase.ListManual(ctx, orgs, employee, page, size)
	if err != nil {
		return nil, err
	}
	data := make([]*v1.FinanceCommissionManualAdjustment, 0, len(items))
	for _, item := range items {
		data = append(data, commissionManualToAPI(item))
	}
	return okList(ctx, &v1.ListCommissionManualAdjustmentsResponse{Data: data, Total: int64(total), Page: int32(page), PageSize: int32(size)}), nil
}

func commissionManualToAPI(x *biz.CommissionManualAdjustment) *v1.FinanceCommissionManualAdjustment {
	return &v1.FinanceCommissionManualAdjustment{
		Id: x.ID.String(), OrganizationId: x.OrganizationID.String(), EmployeeId: x.EmployeeID.String(),
		EmployeeName: x.EmployeeName, CreatedAt: x.CreatedAt.UTC().Format(time.RFC3339),
		Direction: x.Direction, Amount: x.Amount.StringFixed(8), Reason: x.Reason, BaseCurrency: x.BaseCurrency,
		Version: x.Version, CanDelete: x.CanDelete,
	}
}

func (s *SettlementService) CreateCommissionManualAdjustment(ctx context.Context, r *v1.CreateCommissionManualAdjustmentRequest) (*v1.CreateCommissionManualAdjustmentResponse, error) {
	p, employee, err := commissionApplicationPrincipalAndID(ctx, r.GetEmployeeId())
	if err != nil {
		return nil, err
	}
	organization := r.GetOrganizationId()
	orgs, err := organizationIDsForRequestedOrganization(p, access.FinanceCommissionManage, true, &organization)
	if err != nil {
		return nil, err
	}
	amount, err := decimal.NewFromString(r.GetAmount())
	if err != nil || len(orgs) != 1 {
		return nil, biz.ErrCommissionApplicationInvalid
	}
	item, err := s.commissionApplicationUsecase.CreateManual(ctx, orgs[0], p.UserID, employee, r.GetDirection(), amount, r.GetReason(), r.GetIdempotencyKey())
	if err != nil {
		return nil, err
	}
	return ok(ctx, &v1.CreateCommissionManualAdjustmentResponse{Data: commissionManualToAPI(item)}), nil
}

func (s *SettlementService) DeleteCommissionManualAdjustment(ctx context.Context, r *v1.DeleteCommissionManualAdjustmentRequest) (*v1.DeleteCommissionManualAdjustmentResponse, error) {
	p, id, err := commissionApplicationPrincipalAndID(ctx, r.GetId())
	if err != nil {
		return nil, err
	}
	orgs, err := organizationIDsForPermission(p, access.FinanceCommissionManage, true)
	if err != nil {
		return nil, err
	}
	if err := s.commissionApplicationUsecase.DeleteManual(ctx, orgs, p.UserID, id, r.GetExpectedVersion()); err != nil {
		return nil, err
	}
	return ok(ctx, &v1.DeleteCommissionManualAdjustmentResponse{}), nil
}
