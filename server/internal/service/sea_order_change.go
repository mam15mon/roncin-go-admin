package service

import (
	"context"
	"time"

	"github.com/google/uuid"

	v1 "github.com/roncin/roncin-go-admin/server/api/order/v1"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
)

type SeaOrderChangeService struct {
	v1.UnimplementedSeaOrderChangeServiceServer
	usecase *biz.SeaOrderChangeUsecase
}

func NewSeaOrderChangeService(usecase *biz.SeaOrderChangeUsecase) *SeaOrderChangeService {
	return &SeaOrderChangeService{usecase: usecase}
}

func (s *SeaOrderChangeService) GetSeaOrderChangeActions(ctx context.Context, request *v1.GetSeaOrderChangeActionsRequest) (*v1.GetSeaOrderChangeActionsResponse, error) {
	principal, err := biz.RequirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	orderID, err := uuid.Parse(request.GetOrderId())
	if err != nil {
		return nil, biz.ErrSeaOrderSplitInvalidArgument
	}

	actions, err := s.usecase.GetChangeActions(ctx, principal.Organization.ID, orderID)
	if err != nil {
		return nil, err
	}

	return ok(ctx, &v1.GetSeaOrderChangeActionsResponse{
		Data: &v1.SeaOrderChangeActionsData{
			CanSplit:               actions.CanSplit,
			CanReassign:            actions.CanReassign,
			SplitBlockedReasons:    actions.SplitBlockedReasons,
			ReassignBlockedReasons: actions.ReassignBlockedReasons,
		},
	}), nil
}

func (s *SeaOrderChangeService) ListSeaOrderChangeEvents(ctx context.Context, request *v1.ListSeaOrderChangeEventsRequest) (*v1.ListSeaOrderChangeEventsResponse, error) {
	principal, err := biz.RequirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	orderID, err := uuid.Parse(request.GetOrderId())
	if err != nil {
		return nil, biz.ErrSeaOrderSplitInvalidArgument
	}

	page, pageSize := biz.ListPagination(int(request.GetPage()), int(request.GetPageSize()), 20)
	if !biz.ValidListPagination(page, pageSize) {
		return nil, biz.ErrSeaOrderSplitInvalidArgument
	}

	items, total, err := s.usecase.ListChangeEvents(ctx, principal.Organization.ID, orderID, int32(page), int32(pageSize))
	if err != nil {
		return nil, err
	}

	data := make([]*v1.SeaOrderChangeEventSummary, 0, len(items))
	for _, it := range items {
		opID := ""
		if it.OperatorID != nil {
			opID = it.OperatorID.String()
		}
		item := &v1.SeaOrderChangeEventSummary{
			Id:           it.ID.String(),
			EventType:    it.EventType,
			CreatedAt:    it.CreatedAt.UTC().Format(time.RFC3339),
			OperatorId:   opID,
			OperatorName: it.OperatorName,
			NoteOrReason: it.NoteOrReason,
		}
		if ss := it.SplitSummary; ss != nil {
			res := make([]*v1.SeaOrderSplitResultSummaryItem, 0, len(ss.Results))
			for _, r := range ss.Results {
				res = append(res, &v1.SeaOrderSplitResultSummaryItem{
					ResultRole:    r.ResultRole,
					OrderId:       r.OrderID.String(),
					OrderNo:       r.OrderNo,
					FinalMasterNo: r.FinalMasterNo,
					PackageCount:  r.PackageCount,
					GrossWeightKg: biz.FormatDecimal3(r.GrossWeightKg),
					VolumeCbm:     biz.FormatDecimal6(r.VolumeCbm),
				})
			}
			item.SplitSummary = &v1.SeaOrderSplitEventSummary{
				SourceOrderId: ss.SourceOrderID.String(),
				SourceOrderNo: ss.SourceOrderNo,
				ResultCount:   ss.ResultCount,
				Results:       res,
			}
		}
		if rs := it.ReassignmentSummary; rs != nil {
			item.ReassignmentSummary = &v1.SeaOrderReassignmentEventSummary{
				OrderId:                rs.OrderID.String(),
				OrderNo:                rs.OrderNo,
				PreviousMasterNo:       rs.PreviousMasterNo,
				TargetMasterNo:         rs.TargetMasterNo,
				ResponsibilityType:     rs.ResponsibilityType,
				ResponsiblePartnerName: rs.ResponsiblePartnerName,
				Reason:                 rs.Reason,
				Confirmation:           seaExternalConfirmationToAPI(rs.Confirmation),
			}
		}
		data = append(data, item)
	}

	return okList(ctx, &v1.ListSeaOrderChangeEventsResponse{
		Data:  data,
		Total: total,
	}), nil
}

func (s *SeaOrderChangeService) GetSeaOrderChangeEvent(ctx context.Context, request *v1.GetSeaOrderChangeEventRequest) (*v1.GetSeaOrderChangeEventResponse, error) {
	principal, err := biz.RequirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	orderID, err := uuid.Parse(request.GetOrderId())
	if err != nil {
		return nil, biz.ErrSeaOrderSplitInvalidArgument
	}
	eventID, err := uuid.Parse(request.GetEventId())
	if err != nil {
		return nil, biz.ErrSeaOrderSplitInvalidArgument
	}

	detail, err := s.usecase.GetChangeEvent(ctx, principal.Organization.ID, orderID, eventID, request.GetEventType())
	if err != nil {
		return nil, err
	}

	opID := ""
	if detail.OperatorID != nil {
		opID = detail.OperatorID.String()
	}

	data := &v1.SeaOrderChangeEventDetailData{
		Id:                       detail.ID.String(),
		EventType:                detail.EventType,
		CreatedAt:                detail.CreatedAt.UTC().Format(time.RFC3339),
		OperatorId:               opID,
		OperatorName:             detail.OperatorName,
		NoteOrReason:             detail.NoteOrReason,
		BeforeSnapshotJson:       detail.BeforeSnapshotJSON,
		AfterSnapshotJson:        detail.AfterSnapshotJSON,
		ConservationSnapshotJson: detail.ConservationSnapshotJSON,
	}
	if ss := detail.SplitSummary; ss != nil {
		res := make([]*v1.SeaOrderSplitResultSummaryItem, 0, len(ss.Results))
		for _, r := range ss.Results {
			res = append(res, &v1.SeaOrderSplitResultSummaryItem{
				ResultRole:    r.ResultRole,
				OrderId:       r.OrderID.String(),
				OrderNo:       r.OrderNo,
				FinalMasterNo: r.FinalMasterNo,
				PackageCount:  r.PackageCount,
				GrossWeightKg: biz.FormatDecimal3(r.GrossWeightKg),
				VolumeCbm:     biz.FormatDecimal6(r.VolumeCbm),
			})
		}
		data.SplitSummary = &v1.SeaOrderSplitEventSummary{
			SourceOrderId: ss.SourceOrderID.String(),
			SourceOrderNo: ss.SourceOrderNo,
			ResultCount:   ss.ResultCount,
			Results:       res,
		}
	}
	if rs := detail.ReassignmentSummary; rs != nil {
		data.ReassignmentSummary = &v1.SeaOrderReassignmentEventSummary{
			OrderId:                rs.OrderID.String(),
			OrderNo:                rs.OrderNo,
			PreviousMasterNo:       rs.PreviousMasterNo,
			TargetMasterNo:         rs.TargetMasterNo,
			ResponsibilityType:     rs.ResponsibilityType,
			ResponsiblePartnerName: rs.ResponsiblePartnerName,
			Reason:                 rs.Reason,
			Confirmation:           seaExternalConfirmationToAPI(rs.Confirmation),
		}
	}

	return ok(ctx, &v1.GetSeaOrderChangeEventResponse{
		Data: data,
	}), nil
}

var _ v1.SeaOrderChangeServiceServer = (*SeaOrderChangeService)(nil)
