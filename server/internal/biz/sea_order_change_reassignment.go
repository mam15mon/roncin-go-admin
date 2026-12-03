package biz

import (
	"context"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-kratos/kratos/v3/errors"
	"github.com/google/uuid"
)

type SeaOrderReassignmentTargetInput struct {
	TargetType          string // CANDIDATE | NEW
	CandidateID         *uuid.UUID
	CandidateVersion    *uint64
	MasterNo            string
	ShippingLineID      *uuid.UUID
	VesselName          string
	VoyageNo            string
	ETD                 string
	ETA                 string
	OriginLocationID    *uuid.UUID
	DischargeLocationID *uuid.UUID
	TransitLocationID   *uuid.UUID
	CandidateTEID       *uuid.UUID
	CandidateTEVersion  *uint64
}

type SeaOrderReassignmentInput struct {
	OrderID                     uuid.UUID
	IdempotencyKey              string
	RequestFingerprint          string
	Target                      *SeaOrderReassignmentTargetInput
	Reason                      string
	ResponsibilityType          string
	ResponsiblePartnerID        *uuid.UUID
	ExpectedOrderVersion        uint64
	ExpectedLinkVersion         uint64
	ExpectedCandidateMBLVersion *uint64
	ExpectedCandidateTEVersion  *uint64
	Confirmation                *SeaExternalConfirmation
}

type SeaOrderReassignmentPreview struct {
	IsValid bool
	Errors  []string
	// GateBlockedError 是订单内容或共享箱分配门禁未通过时的原始错误。
	// Execute 的前置校验必须原样返回它以保留 409 语义，不得包装成改配 400 阻断。
	GateBlockedError   error
	CurrentMasterBill  *SeaMasterBillSummary
	TargetMasterBill   *SeaMasterBillSummary
	TargetMemberCount  int32
	Differences        []*VoyageDifference
	OrderVersion       uint64
	CurrentLinkVersion uint64
}

type VoyageDifference struct {
	FieldName    string
	Label        string
	CurrentValue string
	TargetValue  string
	IsDifferent  bool
}

type SeaOrderReassignmentEvent struct {
	ID                           uuid.UUID
	CreatedAt                    time.Time
	OrganizationID               uuid.UUID
	OrderID                      uuid.UUID
	OrderNo                      string
	SplitEventID                 *uuid.UUID
	SplitResultID                *uuid.UUID
	IdempotencyKey               string
	RequestFingerprint           string
	PreviousMasterBillID         uuid.UUID
	TargetMasterBillID           uuid.UUID
	PreviousTransportExecutionID uuid.UUID
	TargetTransportExecutionID   uuid.UUID
	PreviousLinkID               uuid.UUID
	TargetLinkID                 uuid.UUID
	PreviousLinkVersion          uint64
	TargetLinkVersion            uint64
	Reason                       string
	ResponsibilityType           string
	ResponsiblePartnerID         *uuid.UUID
	ResponsiblePartnerName       *string
	BeforeSnapshot               []byte
	AfterSnapshot                []byte
	CreatedBy                    *uuid.UUID
	Confirmation                 *SeaExternalConfirmation
}

func validateReassignmentTargetShippingLine(target *SeaOrderReassignmentTargetInput) error {
	if target == nil || target.ShippingLineID == nil || *target.ShippingLineID == uuid.Nil {
		return ErrSeaOrderReassignmentInvalidArgument
	}
	return nil
}

func validateReassignmentCandidateTarget(
	target *SeaOrderReassignmentTargetInput,
	expectedMBLVersion *uint64,
	expectedTEVersion *uint64,
) error {
	if target == nil {
		return ErrSeaOrderReassignmentInvalidArgument
	}
	switch target.TargetType {
	case SplitTargetTypeCandidate:
		if target.CandidateID == nil || *target.CandidateID == uuid.Nil ||
			target.CandidateVersion == nil || *target.CandidateVersion == 0 ||
			target.CandidateTEID == nil || *target.CandidateTEID == uuid.Nil ||
			target.CandidateTEVersion == nil || *target.CandidateTEVersion == 0 ||
			target.ShippingLineID == nil || *target.ShippingLineID == uuid.Nil {
			return ErrSeaOrderReassignmentInvalidArgument
		}
		if expectedMBLVersion != nil && (*expectedMBLVersion == 0 || *expectedMBLVersion != *target.CandidateVersion) {
			return ErrSeaOrderReassignmentInvalidArgument
		}
		if expectedTEVersion != nil && (*expectedTEVersion == 0 || *expectedTEVersion != *target.CandidateTEVersion) {
			return ErrSeaOrderReassignmentInvalidArgument
		}
		if (expectedMBLVersion == nil) != (expectedTEVersion == nil) {
			return ErrSeaOrderReassignmentInvalidArgument
		}
		return nil

	case SplitTargetTypeNew:
		if target.CandidateID != nil ||
			target.CandidateVersion != nil ||
			target.CandidateTEID != nil ||
			target.CandidateTEVersion != nil {
			return ErrSeaOrderReassignmentInvalidArgument
		}
		if expectedMBLVersion != nil || expectedTEVersion != nil {
			return ErrSeaOrderReassignmentInvalidArgument
		}
		return nil

	default:
		return ErrSeaOrderReassignmentInvalidArgument
	}
}

func (uc *SeaOrderChangeUsecase) PreviewReassignment(ctx context.Context, organizationID uuid.UUID, input *SeaOrderReassignmentInput) (*SeaOrderReassignmentPreview, error) {
	if organizationID == uuid.Nil || input == nil || input.OrderID == uuid.Nil || input.Target == nil {
		return nil, ErrSeaOrderReassignmentInvalidArgument
	}
	if err := validateReassignmentTargetShippingLine(input.Target); err != nil {
		return nil, err
	}
	if err := validateReassignmentCandidateTarget(input.Target, nil, nil); err != nil {
		return nil, err
	}
	return uc.repo.PreviewReassignment(ctx, organizationID, input)
}

func (uc *SeaOrderChangeUsecase) ExecuteReassignment(ctx context.Context, organizationID, actorID uuid.UUID, input *SeaOrderReassignmentInput) (*SeaOrderReassignmentEvent, error) {
	if organizationID == uuid.Nil || actorID == uuid.Nil || input == nil || input.OrderID == uuid.Nil || input.Target == nil {
		return nil, ErrSeaOrderReassignmentInvalidArgument
	}
	if strings.TrimSpace(input.IdempotencyKey) == "" || strings.TrimSpace(input.RequestFingerprint) == "" {
		return nil, ErrSeaOrderReassignmentInvalidArgument
	}
	if input.ExpectedOrderVersion == 0 || input.ExpectedLinkVersion == 0 {
		return nil, ErrSeaOrderReassignmentInvalidArgument
	}
	confirmation, err := ValidateSeaExternalConfirmation(input.Confirmation)
	if err != nil {
		return nil, ErrSeaOrderReassignmentInvalidArgument
	}
	input.Confirmation = confirmation
	if err := validateReassignmentTargetShippingLine(input.Target); err != nil {
		return nil, err
	}
	if input.Target.TargetType == SplitTargetTypeCandidate &&
		(input.ExpectedCandidateMBLVersion == nil || input.ExpectedCandidateTEVersion == nil) {
		return nil, ErrSeaOrderReassignmentInvalidArgument
	}
	if err := validateReassignmentCandidateTarget(
		input.Target,
		input.ExpectedCandidateMBLVersion,
		input.ExpectedCandidateTEVersion,
	); err != nil {
		return nil, err
	}
	reason := strings.TrimSpace(input.Reason)
	if utf8.RuneCountInString(reason) < 1 || utf8.RuneCountInString(reason) > 500 {
		return nil, ErrSeaOrderReassignmentInvalidArgument
	}
	input.Reason = reason
	if !isValidResponsibilityType(input.ResponsibilityType) {
		return nil, ErrSeaOrderReassignmentInvalidArgument
	}

	// 1. 先查幂等键并核对指纹（先于依赖当前业务状态的 preview）
	existing, err := uc.repo.GetReassignmentEventByIdempotencyKey(ctx, organizationID, input.IdempotencyKey)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		if existing.RequestFingerprint != input.RequestFingerprint {
			return nil, ErrSeaOrderReassignmentIdempotencyConflict
		}
		return existing, nil
	}

	// 2. 业务层前置校验：改配可行性与航程差异比对
	preview, err := uc.PreviewReassignment(ctx, organizationID, input)
	if err != nil {
		return nil, err
	}
	if !preview.IsValid {
		if preview.GateBlockedError != nil {
			return nil, preview.GateBlockedError
		}
		if len(preview.Errors) > 0 {
			return nil, MetadataError(ErrSeaOrderReassignmentBlocked, map[string]string{
				"error": preview.Errors[0],
			})
		}
		return nil, ErrSeaOrderReassignmentBlocked
	}

	auditResult := "success"
	if isInjectedAuditFailure(ctx) {
		auditResult = "INJECTED_AUDIT_FAILURE"
	}

	audit := &AuditEvent{
		OrganizationID: &organizationID,
		UserID:         &actorID,
		Action:         "order.sea.reassign",
		Result:         auditResult,
		Details: map[string]string{
			"order.id":        input.OrderID.String(),
			"idempotency_key": input.IdempotencyKey,
			"reason":          reason,
			"responsibility":  input.ResponsibilityType,
		},
	}

	var reassignmentEventID uuid.UUID
	err = uc.transactor.WithinTransaction(ctx, func(txCtx context.Context) error {
		// 3. 事务内二次幂等防并发
		existingInTx, transErr := uc.repo.GetReassignmentEventByIdempotencyKey(txCtx, organizationID, input.IdempotencyKey)
		if transErr != nil {
			return transErr
		}
		if existingInTx != nil {
			if existingInTx.RequestFingerprint != input.RequestFingerprint {
				return ErrSeaOrderReassignmentIdempotencyConflict
			}
			reassignmentEventID = existingInTx.ID
			return nil
		}

		// 4. 仓储层执行改配原子写入
		saved, transErr := uc.repo.ExecuteReassignment(txCtx, organizationID, actorID, input, audit)
		if transErr != nil {
			return transErr
		}
		reassignmentEventID = saved.ID
		return nil
	})

	if err != nil {
		// 5. 并发竞态检测：只对明确的幂等唯一冲突重查历史事件
		if errors.Is(err, ErrSeaOrderReassignmentIdempotencyConflict) {
			existingAfter, lookupErr := uc.repo.GetReassignmentEventByIdempotencyKey(ctx, organizationID, input.IdempotencyKey)
			if lookupErr != nil {
				return nil, lookupErr
			}
			if existingAfter != nil {
				if existingAfter.RequestFingerprint == input.RequestFingerprint {
					return existingAfter, nil
				}
				return nil, ErrSeaOrderReassignmentIdempotencyConflict
			}
		}
		return nil, err
	}

	// 6. 事务提交后，必须用普通 ctx 从仓储重读最终响应，不能返回 txCtx 内拼装对象
	return uc.repo.GetReassignmentEvent(ctx, organizationID, input.OrderID, reassignmentEventID)
}

func isValidResponsibilityType(t string) bool {
	switch t {
	case ResponsibilityTypeCarrier, ResponsibilityTypeCustomer, ResponsibilityTypeCustoms, ResponsibilityTypeOwnCompany, ResponsibilityTypeForceMajeure, ResponsibilityTypeOther:
		return true
	default:
		return false
	}
}
