package service

import (
	"context"
	"time"

	"github.com/google/uuid"

	v1 "github.com/roncin/roncin-go-admin/server/api/order/v1"
	"github.com/roncin/roncin-go-admin/server/internal/access"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
)

func (s *SeaOrderChangeService) GetSeaOrderSplitContext(ctx context.Context, request *v1.GetSeaOrderSplitContextRequest) (*v1.GetSeaOrderSplitContextResponse, error) {
	principal, err := biz.RequirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	orderID, err := uuid.Parse(request.GetOrderId())
	if err != nil {
		return nil, biz.ErrSeaOrderSplitInvalidArgument
	}

	splitCtx, err := s.usecase.GetSplitContext(ctx, principal.Organization.ID, orderID)
	if err != nil {
		return nil, err
	}

	hbls := make([]*v1.SeaOrderSplitHouseBillItem, 0, len(splitCtx.HouseBills))
	for _, h := range splitCtx.HouseBills {
		hbls = append(hbls, &v1.SeaOrderSplitHouseBillItem{
			Id:      h.ID.String(),
			HouseNo: h.HouseNo,
			Status:  h.Status,
			Version: h.Version,
		})
	}

	cargoItems := make([]*v1.SeaOrderSplitCargoItem, 0, len(splitCtx.CargoItems))
	for _, ci := range splitCtx.CargoItems {
		cargoItems = append(cargoItems, &v1.SeaOrderSplitCargoItem{
			Id:            ci.ID.String(),
			CargoName:     ci.CargoName,
			PackageCount:  ci.PackageCount,
			GrossWeightKg: biz.FormatDecimal3(ci.GrossWeightKg),
			VolumeCbm:     biz.FormatDecimal6(ci.VolumeCbm),
			Version:       ci.Version,
		})
	}

	containers := make([]*v1.SeaOrderSplitContainerItem, 0, len(splitCtx.Containers))
	for _, c := range splitCtx.Containers {
		containers = append(containers, &v1.SeaOrderSplitContainerItem{
			Id:                c.ID.String(),
			ContainerNo:       c.ContainerNo,
			ContainerSpecId:   c.ContainerSpecID.String(),
			ContainerSpecName: c.ContainerSpecName,
			PackageCount:      c.PackageCount,
			GrossWeightKg:     biz.FormatDecimal3(c.GrossWeightKg),
			VolumeCbm:         biz.FormatDecimal6(c.VolumeCbm),
			Version:           c.Version,
		})
	}

	var curHbl *v1.SeaOrderSplitHouseBillItem
	if h := splitCtx.CurrentHouseBill; h != nil {
		curHbl = &v1.SeaOrderSplitHouseBillItem{
			Id:      h.ID.String(),
			HouseNo: h.HouseNo,
			Status:  h.Status,
			Version: h.Version,
		}
	}

	sharedAllocs := make([]*v1.SeaOrderSplitSharedContainerAllocationItem, 0, len(splitCtx.SharedContainerAllocations))
	for _, sc := range splitCtx.SharedContainerAllocations {
		sharedAllocs = append(sharedAllocs, &v1.SeaOrderSplitSharedContainerAllocationItem{
			AllocationId:           sc.AllocationID.String(),
			SharedContainerId:      sc.SharedContainerID.String(),
			ContainerNo:            sc.ContainerNo,
			ContainerSpecId:        sc.ContainerSpecID.String(),
			ContainerSpecName:      sc.ContainerSpecName,
			CargoItemId:            sc.CargoItemID.String(),
			PackageCount:           sc.PackageCount,
			GrossWeightKg:          biz.FormatDecimal3(sc.GrossWeightKg),
			VolumeCbm:              biz.FormatDecimal6(sc.VolumeCbm),
			SharedContainerVersion: sc.SharedContainerVersion,
		})
	}

	fees := make([]*v1.SeaOrderSplitDraftFeeItem, 0, len(splitCtx.DraftFees))
	for _, f := range splitCtx.DraftFees {
		fees = append(fees, &v1.SeaOrderSplitDraftFeeItem{
			Id:                  f.ID.String(),
			FeeCode:             f.FeeCode,
			FeeName:             f.FeeName,
			Direction:           f.Direction,
			SettlementPartyId:   f.SettlementPartyID.String(),
			SettlementPartyName: f.SettlementPartyName,
			Currency:            f.Currency,
			TotalAmount:         biz.FormatDecimal8(f.TotalAmount),
			BaseCurrency:        f.BaseCurrency,
			BaseCurrencyAmount:  biz.FormatDecimal8(f.BaseCurrencyAmount),
			Version:             f.Version,
		})
	}

	attachments := make([]*v1.SeaOrderSplitAttachmentItem, 0, len(splitCtx.Attachments))
	for _, att := range splitCtx.Attachments {
		attachments = append(attachments, &v1.SeaOrderSplitAttachmentItem{
			Id:       att.ID.String(),
			AssetId:  att.AssetID.String(),
			FileName: att.FileName,
			MimeType: att.MIMEType,
			FileSize: att.FileSize,
			DocType:  att.DocType,
		})
	}

	plans := make([]*v1.SeaOrderSplitContainerPlanItem, 0, len(splitCtx.ContainerPlans))
	for _, p := range splitCtx.ContainerPlans {
		plans = append(plans, &v1.SeaOrderSplitContainerPlanItem{
			ContainerSpecId:   p.ContainerSpecID.String(),
			ContainerSpecName: p.ContainerSpecName,
			Quantity:          p.Quantity,
		})
	}

	var mblSummary *v1.SeaOrderSplitMasterBillSummary
	if mb := splitCtx.CurrentMasterBill; mb != nil {
		origLoc := ""
		if mb.OriginLocationID != nil {
			origLoc = mb.OriginLocationID.String()
		}
		disLoc := ""
		if mb.DischargeLocationID != nil {
			disLoc = mb.DischargeLocationID.String()
		}
		tranLoc := ""
		if mb.TransitLocationID != nil {
			tranLoc = mb.TransitLocationID.String()
		}
		mblSummary = &v1.SeaOrderSplitMasterBillSummary{
			Id:                        mb.MasterBillID.String(),
			MasterNo:                  mb.MasterNo,
			ShippingLineId:            mb.ShippingLineID.String(),
			ShippingLineName:          mb.ShippingLineName,
			VesselName:                mb.VesselName,
			VoyageNo:                  mb.VoyageNo,
			Etd:                       mb.ETD,
			Eta:                       mb.ETA,
			Version:                   mb.Version,
			OriginLocationId:          origLoc,
			OriginLocationName:        mb.OriginLocationName,
			DischargeLocationId:       disLoc,
			DischargeLocationName:     mb.DischargeLocationName,
			TransitLocationId:         tranLoc,
			TransitLocationName:       mb.TransitLocationName,
			TransportExecutionId:      mb.TransportExecutionID.String(),
			TransportExecutionVersion: mb.TransportExecutionVersion,
		}
	}

	fp := splitCtx.AttachmentReferenceFingerprint
	bookingNo := splitCtx.BookingNo
	data := &v1.SeaOrderSplitContextData{
		OrderId:                        splitCtx.OrderID.String(),
		OrderNo:                        splitCtx.OrderNo,
		BusinessType:                   splitCtx.BusinessType,
		ShipmentType:                   splitCtx.ShipmentType,
		FlowStatus:                     splitCtx.FlowStatus,
		OrderVersion:                   splitCtx.OrderVersion,
		CustomerReferenceNo:            splitCtx.CustomerReferenceNo,
		InternalReferenceNo:            splitCtx.InternalReferenceNo,
		BookingNotes:                   splitCtx.BookingNotes,
		AllocationNotes:                splitCtx.AllocationNotes,
		OperationNotes:                 splitCtx.OperationNotes,
		CurrentMasterBill:              mblSummary,
		CurrentLinkId:                  splitCtx.CurrentLinkID.String(),
		CurrentLinkVersion:             splitCtx.CurrentLinkVersion,
		DocumentStructure:              splitCtx.DocumentStructure,
		HouseBills:                     hbls,
		CurrentHouseBill:               curHbl,
		CargoItems:                     cargoItems,
		Containers:                     containers,
		SharedContainerAllocations:     sharedAllocs,
		DraftFees:                      fees,
		Attachments:                    attachments,
		ContainerPlans:                 plans,
		AttachmentReferenceFingerprint: &fp,
		BookingNo:                      &bookingNo,
	}

	return ok(ctx, &v1.GetSeaOrderSplitContextResponse{
		Data: data,
	}), nil
}

func (s *SeaOrderChangeService) PreviewSeaOrderSplit(ctx context.Context, request *v1.PreviewSeaOrderSplitRequest) (*v1.PreviewSeaOrderSplitResponse, error) {
	principal, err := biz.RequirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	input, err := mapSplitInput(request.GetOrderId(), request.Note, request.GetTargets(), request.GetResults(), request.GetExpectedVersions())
	if err != nil {
		return nil, err
	}

	preview, err := s.usecase.PreviewSplit(ctx, principal.Organization.ID, input)
	if err != nil {
		return nil, err
	}

	return ok(ctx, &v1.PreviewSeaOrderSplitResponse{
		Data: mapSplitPreviewToAPI(preview),
	}), nil
}

func (s *SeaOrderChangeService) ExecuteSeaOrderSplit(ctx context.Context, request *v1.ExecuteSeaOrderSplitRequest) (*v1.ExecuteSeaOrderSplitResponse, error) {
	principal, err := biz.RequirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	input, err := mapSplitInput(request.GetOrderId(), request.Note, request.GetTargets(), request.GetResults(), request.GetExpectedVersions())
	if err != nil {
		return nil, err
	}
	if splitUsesDifferentMasterBill(input) && !principal.HasPermissionInScope(
		access.OrderPermission(access.OrderBusinessSE, access.OrderReassign),
		biz.DataScopeOrganization,
	) {
		return nil, biz.ErrPermissionDenied
	}
	input.IdempotencyKey = request.GetIdempotencyKey()
	input.RequestFingerprint = request.GetRequestFingerprint()
	// confirmation 仅在存在非当前母单目标时必填，由用例层校验；未携带时保持 nil
	if request.GetConfirmation() != nil {
		input.Confirmation, err = seaExternalConfirmationFromAPI(request.GetConfirmation())
		if err != nil {
			return nil, err
		}
	}

	event, err := s.usecase.ExecuteSplit(ctx, principal.Organization.ID, principal.UserID, input)
	if err != nil {
		return nil, err
	}

	var origRef *v1.SeaOrderSplitOrderReference
	createdOrders := make([]*v1.SeaOrderSplitCreatedOrder, 0)
	for _, res := range event.Results {
		if res.ResultRole == biz.ResultRoleOriginal {
			origRef = &v1.SeaOrderSplitOrderReference{
				OrderId: res.OrderID.String(),
				OrderNo: res.OrderNo,
			}
		} else {
			createdOrders = append(createdOrders, &v1.SeaOrderSplitCreatedOrder{
				OrderId:         res.OrderID.String(),
				OrderNo:         res.OrderNo,
				ClientResultKey: res.ClientResultKey,
			})
		}
	}

	reassignIDs := make([]string, 0, len(event.ReassignmentEventIDs))
	for _, rid := range event.ReassignmentEventIDs {
		reassignIDs = append(reassignIDs, rid.String())
	}

	return ok(ctx, &v1.ExecuteSeaOrderSplitResponse{
		Data: &v1.ExecuteSeaOrderSplitData{
			SplitEventId:         event.ID.String(),
			CreatedAt:            event.CreatedAt.UTC().Format(time.RFC3339),
			OriginalOrder:        origRef,
			CreatedOrders:        createdOrders,
			ReassignmentEventIds: reassignIDs,
		},
	}), nil
}

func splitUsesDifferentMasterBill(input *biz.SeaOrderSplitInput) bool {
	if input == nil {
		return false
	}
	targetTypes := make(map[string]string, len(input.Targets))
	for _, target := range input.Targets {
		if target != nil {
			targetTypes[target.ClientTargetKey] = target.TargetType
		}
	}
	for _, result := range input.Results {
		if result == nil {
			continue
		}
		targetType := targetTypes[result.ClientTargetKey]
		if targetType == biz.SplitTargetTypeNew || targetType == biz.SplitTargetTypeCandidate {
			return true
		}
	}
	return false
}
