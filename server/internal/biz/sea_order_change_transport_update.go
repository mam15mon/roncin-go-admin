package biz

import (
	"context"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
)

type SeaTransportExecutionUpdateInput struct {
	OriginLocationID    *uuid.UUID
	DischargeLocationID *uuid.UUID
	TransitLocationID   *uuid.UUID
	VesselName          string
	VoyageNo            string
	ETD                 *time.Time
	ETA                 *time.Time
}

type SeaTransportExecutionUpdateCommand struct {
	OrderID                           uuid.UUID
	ExpectedTransportExecutionVersion uint64
	Input                             *SeaTransportExecutionUpdateInput
	Reason                            string
	IdempotencyKey                    string
}

type SeaTransportExecutionUpdatePreview struct {
	TransportExecutionID      uuid.UUID
	TransportExecutionVersion uint64
	MemberOrderIDs            []uuid.UUID
	Differences               []*VoyageDifference
	Impacts                   []*SeaDocumentDownstreamImpact
	Executable                bool
}

type SeaTransportExecutionUpdateResult struct {
	TransportExecution *SeaTransportExecution
	VersionID          uuid.UUID
}

func validateTransportExecutionUpdateCommand(input *SeaTransportExecutionUpdateCommand, execute bool) (*SeaTransportExecutionUpdateCommand, error) {
	if input == nil || input.OrderID == uuid.Nil || input.ExpectedTransportExecutionVersion == 0 || input.Input == nil {
		return nil, ErrSeaOrderReassignmentInvalidArgument
	}
	reason, err := normalizeRequiredChangeText(input.Reason, 500)
	if err != nil {
		return nil, ErrSeaOrderReassignmentInvalidArgument
	}
	out := *input
	out.Reason = reason
	out.Input = &SeaTransportExecutionUpdateInput{
		OriginLocationID: input.Input.OriginLocationID, DischargeLocationID: input.Input.DischargeLocationID,
		TransitLocationID: input.Input.TransitLocationID, VesselName: strings.TrimSpace(input.Input.VesselName),
		VoyageNo: strings.TrimSpace(input.Input.VoyageNo), ETD: input.Input.ETD, ETA: input.Input.ETA,
	}
	for _, id := range []*uuid.UUID{out.Input.OriginLocationID, out.Input.DischargeLocationID, out.Input.TransitLocationID} {
		if id != nil && *id == uuid.Nil {
			return nil, ErrSeaOrderReassignmentInvalidArgument
		}
	}
	if utf8.RuneCountInString(out.Input.VesselName) > 128 || utf8.RuneCountInString(out.Input.VoyageNo) > 64 || out.Input.ETD != nil && out.Input.ETA != nil && out.Input.ETA.Before(*out.Input.ETD) {
		return nil, ErrSeaOrderReassignmentInvalidArgument
	}
	if execute {
		out.IdempotencyKey, err = normalizeRequiredChangeText(input.IdempotencyKey, 128)
		if err != nil {
			return nil, ErrSeaOrderReassignmentInvalidArgument
		}
	}
	return &out, nil
}

func (uc *SeaOrderChangeUsecase) PreviewTransportExecutionUpdate(ctx context.Context, organizationID uuid.UUID, input *SeaTransportExecutionUpdateCommand) (*SeaTransportExecutionUpdatePreview, error) {
	validated, err := validateTransportExecutionUpdateCommand(input, false)
	if err != nil || organizationID == uuid.Nil {
		return nil, ErrSeaOrderReassignmentInvalidArgument
	}
	return uc.repo.PreviewTransportExecutionUpdate(ctx, organizationID, validated)
}

func (uc *SeaOrderChangeUsecase) ExecuteTransportExecutionUpdate(ctx context.Context, organizationID, actorID uuid.UUID, input *SeaTransportExecutionUpdateCommand) (*SeaTransportExecutionUpdateResult, error) {
	validated, err := validateTransportExecutionUpdateCommand(input, true)
	if err != nil || organizationID == uuid.Nil || actorID == uuid.Nil {
		return nil, ErrSeaOrderReassignmentInvalidArgument
	}
	audit := &AuditEvent{OrganizationID: &organizationID, UserID: &actorID, Action: "order.sea.transport_execution.update", Result: "success", Details: map[string]string{"order.id": validated.OrderID.String(), "reason": validated.Reason}}
	return uc.repo.ExecuteTransportExecutionUpdate(ctx, organizationID, actorID, validated, audit)
}
