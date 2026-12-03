package service

import (
	"context"
	"time"

	"github.com/google/uuid"

	v1 "github.com/roncin/roncin-go-admin/server/api/order/v1"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
)

func (s *SeaOrderChangeService) PreviewSeaOrderReassignment(ctx context.Context, request *v1.PreviewSeaOrderReassignmentRequest) (*v1.PreviewSeaOrderReassignmentResponse, error) {
	principal, err := biz.RequirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	orderID, err := uuid.Parse(request.GetOrderId())
	if err != nil {
		return nil, biz.ErrSeaOrderReassignmentInvalidArgument
	}

	target, err := mapReassignTarget(request.GetTarget())
	if err != nil {
		return nil, err
	}
	input := &biz.SeaOrderReassignmentInput{
		OrderID: orderID,
		Target:  target,
	}

	preview, err := s.usecase.PreviewReassignment(ctx, principal.Organization.ID, input)
	if err != nil {
		return nil, err
	}

	diffs := make([]*v1.VoyageDifferenceItem, 0, len(preview.Differences))
	for _, d := range preview.Differences {
		diffs = append(diffs, &v1.VoyageDifferenceItem{
			FieldName:    d.FieldName,
			Label:        d.Label,
			CurrentValue: d.CurrentValue,
			TargetValue:  d.TargetValue,
			IsDifferent:  d.IsDifferent,
		})
	}

	data := &v1.SeaOrderReassignmentPreviewData{
		IsValid:            preview.IsValid,
		Errors:             preview.Errors,
		CurrentMasterBill:  mapMblSummaryToAPI(preview.CurrentMasterBill),
		TargetMasterBill:   mapMblSummaryToAPI(preview.TargetMasterBill),
		TargetMemberCount:  preview.TargetMemberCount,
		Differences:        diffs,
		OrderVersion:       preview.OrderVersion,
		CurrentLinkVersion: preview.CurrentLinkVersion,
	}

	return ok(ctx, &v1.PreviewSeaOrderReassignmentResponse{
		Data: data,
	}), nil
}

func (s *SeaOrderChangeService) ExecuteSeaOrderReassignment(ctx context.Context, request *v1.ExecuteSeaOrderReassignmentRequest) (*v1.ExecuteSeaOrderReassignmentResponse, error) {
	principal, err := biz.RequirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	orderID, err := uuid.Parse(request.GetOrderId())
	if err != nil {
		return nil, biz.ErrSeaOrderReassignmentInvalidArgument
	}
	if request.GetExpectedOrderVersion() == 0 || request.GetExpectedLinkVersion() == 0 {
		return nil, biz.ErrSeaOrderReassignmentInvalidArgument
	}

	target, err := mapReassignTarget(request.GetTarget())
	if err != nil {
		return nil, err
	}
	var respPartnerID *uuid.UUID
	if request.GetResponsiblePartnerId() != "" {
		pID, err := uuid.Parse(request.GetResponsiblePartnerId())
		if err != nil || pID == uuid.Nil {
			return nil, biz.ErrSeaOrderReassignmentInvalidArgument
		}
		respPartnerID = &pID
	}

	input := &biz.SeaOrderReassignmentInput{
		OrderID:                     orderID,
		IdempotencyKey:              request.GetIdempotencyKey(),
		RequestFingerprint:          request.GetRequestFingerprint(),
		Target:                      target,
		Reason:                      request.GetReason(),
		ResponsibilityType:          request.GetResponsibilityType(),
		ResponsiblePartnerID:        respPartnerID,
		ExpectedOrderVersion:        request.GetExpectedOrderVersion(),
		ExpectedLinkVersion:         request.GetExpectedLinkVersion(),
		ExpectedCandidateMBLVersion: request.ExpectedCandidateMblVersion,
		ExpectedCandidateTEVersion:  request.ExpectedCandidateTeVersion,
	}
	input.Confirmation, err = seaExternalConfirmationFromAPI(request.GetConfirmation())
	if err != nil {
		return nil, biz.ErrSeaOrderReassignmentInvalidArgument
	}

	event, err := s.usecase.ExecuteReassignment(ctx, principal.Organization.ID, principal.UserID, input)
	if err != nil {
		return nil, err
	}

	return ok(ctx, &v1.ExecuteSeaOrderReassignmentResponse{
		Data: &v1.ExecuteSeaOrderReassignmentData{
			ReassignmentEventId: event.ID.String(),
			CreatedAt:           event.CreatedAt.UTC().Format(time.RFC3339),
			OrderId:             event.OrderID.String(),
			OrderNo:             event.OrderNo,
			TargetMasterBillId:  event.TargetMasterBillID.String(),
			TargetMasterNo:      request.GetTarget().GetMasterNo(),
		},
	}), nil
}

func mapReassignTarget(t *v1.SeaOrderReassignmentTargetInput) (*biz.SeaOrderReassignmentTargetInput, error) {
	if t == nil {
		return nil, biz.ErrSeaOrderReassignmentInvalidArgument
	}
	var candID *uuid.UUID
	if t.CandidateId != nil && *t.CandidateId != "" {
		c, err := uuid.Parse(*t.CandidateId)
		if err != nil || c == uuid.Nil {
			return nil, biz.ErrSeaOrderReassignmentInvalidArgument
		}
		candID = &c
	}
	var shippingLineID *uuid.UUID
	if t.ShippingLineId != nil && *t.ShippingLineId != "" {
		c, err := uuid.Parse(*t.ShippingLineId)
		if err != nil || c == uuid.Nil {
			return nil, biz.ErrSeaOrderReassignmentInvalidArgument
		}
		shippingLineID = &c
	}
	var origLocID *uuid.UUID
	if t.OriginLocationId != nil && *t.OriginLocationId != "" {
		c, err := uuid.Parse(*t.OriginLocationId)
		if err != nil || c == uuid.Nil {
			return nil, biz.ErrSeaOrderReassignmentInvalidArgument
		}
		origLocID = &c
	}
	var disLocID *uuid.UUID
	if t.DischargeLocationId != nil && *t.DischargeLocationId != "" {
		c, err := uuid.Parse(*t.DischargeLocationId)
		if err != nil || c == uuid.Nil {
			return nil, biz.ErrSeaOrderReassignmentInvalidArgument
		}
		disLocID = &c
	}
	var tranLocID *uuid.UUID
	if t.TransitLocationId != nil && *t.TransitLocationId != "" {
		c, err := uuid.Parse(*t.TransitLocationId)
		if err != nil || c == uuid.Nil {
			return nil, biz.ErrSeaOrderReassignmentInvalidArgument
		}
		tranLocID = &c
	}
	var candTeID *uuid.UUID
	if t.CandidateTeId != nil && *t.CandidateTeId != "" {
		c, err := uuid.Parse(*t.CandidateTeId)
		if err != nil || c == uuid.Nil {
			return nil, biz.ErrSeaOrderReassignmentInvalidArgument
		}
		candTeID = &c
	}
	return &biz.SeaOrderReassignmentTargetInput{
		TargetType:          t.GetTargetType(),
		CandidateID:         candID,
		CandidateVersion:    t.CandidateVersion,
		CandidateTEID:       candTeID,
		CandidateTEVersion:  t.CandidateTeVersion,
		MasterNo:            t.GetMasterNo(),
		ShippingLineID:      shippingLineID,
		VesselName:          t.GetVesselName(),
		VoyageNo:            t.GetVoyageNo(),
		ETD:                 t.GetEtd(),
		ETA:                 t.GetEta(),
		OriginLocationID:    origLocID,
		DischargeLocationID: disLocID,
		TransitLocationID:   tranLocID,
	}, nil
}
