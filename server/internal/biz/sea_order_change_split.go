package biz

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-kratos/kratos/v3/errors"
	"github.com/google/uuid"
)

func (uc *SeaOrderChangeUsecase) GetSplitContext(ctx context.Context, organizationID, orderID uuid.UUID) (*SeaOrderSplitContext, error) {
	if organizationID == uuid.Nil || orderID == uuid.Nil {
		return nil, ErrSeaOrderSplitInvalidArgument
	}
	return uc.repo.GetSplitContext(ctx, organizationID, orderID)
}

func parseOptionalTime(s string) *time.Time {
	trimmed := strings.TrimSpace(s)
	if trimmed == "" {
		return nil
	}
	t, err := time.Parse(time.RFC3339, trimmed)
	if err != nil {
		return nil
	}
	return &t
}

func validateSplitTargetsAndResults(targets []*SeaOrderSplitTargetInput, results []*SeaOrderSplitResultInput, expected *SeaOrderSplitExpectedVersions) error {
	if len(targets) == 0 {
		return ErrSeaOrderSplitInvalidArgument
	}

	seenTargetKeys := make(map[string]*SeaOrderSplitTargetInput, len(targets))
	for _, target := range targets {
		if target == nil {
			return ErrSeaOrderSplitInvalidArgument
		}
		targetKey := target.ClientTargetKey
		if strings.TrimSpace(targetKey) == "" {
			return ErrSeaOrderSplitInvalidArgument
		}
		if _, exists := seenTargetKeys[targetKey]; exists {
			return ErrSeaOrderSplitInvalidArgument
		}
		seenTargetKeys[targetKey] = target
		switch target.TargetType {
		case SplitTargetTypeCurrent:
			if target.CandidateID != nil ||
				target.CandidateVersion != nil ||
				target.CandidateTEID != nil ||
				target.CandidateTEVersion != nil ||
				target.MasterNo != "" ||
				target.ShippingLineID != nil ||
				target.VesselName != "" ||
				target.VoyageNo != "" ||
				target.ETD != "" ||
				target.ETA != "" ||
				target.OriginLocationID != nil ||
				target.DischargeLocationID != nil ||
				target.TransitLocationID != nil {
				return ErrSeaOrderSplitInvalidArgument
			}

		case SplitTargetTypeCandidate:
			if target.CandidateID == nil || *target.CandidateID == uuid.Nil ||
				target.CandidateVersion == nil || *target.CandidateVersion == 0 ||
				target.CandidateTEID == nil || *target.CandidateTEID == uuid.Nil ||
				target.CandidateTEVersion == nil || *target.CandidateTEVersion == 0 {
				return ErrSeaOrderSplitInvalidArgument
			}
			if target.ShippingLineID == nil || *target.ShippingLineID == uuid.Nil {
				return ErrSeaOrderSplitInvalidArgument
			}
			if expected != nil {
				if expected.CandidateMBLVersions == nil ||
					expected.CandidateMBLVersions[*target.CandidateID] != *target.CandidateVersion ||
					expected.CandidateTEVersions == nil ||
					expected.CandidateTEVersions[*target.CandidateTEID] != *target.CandidateTEVersion {
					return ErrSeaOrderSplitInvalidArgument
				}
			}

		case SplitTargetTypeNew:
			if target.CandidateID != nil ||
				target.CandidateVersion != nil ||
				target.CandidateTEID != nil ||
				target.CandidateTEVersion != nil {
				return ErrSeaOrderSplitInvalidArgument
			}
			if _, err := ValidateAndNormalizeSeaMasterNo(target.MasterNo); err != nil {
				return err
			}
			if target.ShippingLineID == nil || *target.ShippingLineID == uuid.Nil {
				return ErrSeaOrderSplitInvalidArgument
			}
			if strings.TrimSpace(target.VesselName) == "" || strings.TrimSpace(target.VoyageNo) == "" {
				return ErrSeaOrderSplitInvalidArgument
			}
			if strings.TrimSpace(target.ETD) != "" && parseOptionalTime(target.ETD) == nil {
				return ErrSeaMasterBillInvalidArgument
			}
			if strings.TrimSpace(target.ETA) != "" && parseOptionalTime(target.ETA) == nil {
				return ErrSeaMasterBillInvalidArgument
			}

		default:
			return ErrSeaOrderSplitInvalidArgument
		}
	}

	if len(results) < 2 {
		return ErrSeaOrderSplitInvalidArgument
	}
	originalCount := 0
	createdCount := 0
	// 请求内分单号去重按目标批次分组（与批次内一号一案同口径）：同目标批次
	// 同号拒绝；目标批次不同放行（跨批次重号合法）。CURRENT 目标统一占位一个
	// 批次键（同请求内所有 CURRENT 结果共享当前母单批次）；NEW 目标为全新
	// 批次，按目标键区分。
	targetBatchKeys := make(map[string]string, len(targets))
	for _, target := range targets {
		switch target.TargetType {
		case SplitTargetTypeCurrent:
			targetBatchKeys[target.ClientTargetKey] = "current"
		case SplitTargetTypeCandidate:
			targetBatchKeys[target.ClientTargetKey] = "mbl:" + target.CandidateID.String()
		default: // NEW：全新批次
			targetBatchKeys[target.ClientTargetKey] = "new:" + target.ClientTargetKey
		}
	}
	seenHouseNos := make(map[string]struct{})
	for _, res := range results {
		if res == nil {
			return ErrSeaOrderSplitInvalidArgument
		}
		if res.ResultRole == ResultRoleOriginal {
			originalCount++
		} else if res.ResultRole == ResultRoleCreated {
			createdCount++
		} else {
			return ErrSeaOrderSplitInvalidArgument
		}
		if _, exists := seenTargetKeys[res.ClientTargetKey]; !exists {
			return ErrSeaOrderSplitInvalidArgument
		}
		if res.HouseBill != nil {
			normalizedHouseNo, err := NormalizeSeaHouseNo(res.HouseBill.HouseNo)
			if err != nil {
				return err
			}
			houseKey := targetBatchKeys[res.ClientTargetKey] + "|" + normalizedHouseNo
			if _, seen := seenHouseNos[houseKey]; seen {
				return ErrSeaHouseBillExists
			}
			seenHouseNos[houseKey] = struct{}{}
			if res.HouseBill.IssuerSource == "" {
				return ErrSeaOrderSplitInvalidArgument
			}
		}
		for _, ca := range res.CargoAllocations {
			if ca == nil || ca.CargoItemID == uuid.Nil || ca.PackageCount < 0 || ca.GrossWeightKg.IsNegative() || ca.VolumeCbm.IsNegative() {
				return ErrSeaOrderSplitInvalidArgument
			}
		}
		for _, sca := range res.SharedContainerAllocations {
			if sca == nil || sca.AllocationID == uuid.Nil || sca.PackageCount < 0 || sca.GrossWeightKg.IsNegative() || sca.VolumeCbm.IsNegative() {
				return ErrSeaOrderSplitInvalidArgument
			}
		}
	}
	if originalCount != 1 || createdCount < 1 {
		return ErrSeaOrderSplitInvalidArgument
	}

	return nil
}

func (uc *SeaOrderChangeUsecase) PreviewSplit(ctx context.Context, organizationID uuid.UUID, input *SeaOrderSplitInput) (*SeaOrderSplitPreview, error) {
	if organizationID == uuid.Nil || input == nil || input.OrderID == uuid.Nil {
		return nil, ErrSeaOrderSplitInvalidArgument
	}
	if err := validateSplitTargetsAndResults(input.Targets, input.Results, input.ExpectedVersions); err != nil {
		return nil, err
	}
	return uc.repo.PreviewSplit(ctx, organizationID, input)
}

func (uc *SeaOrderChangeUsecase) ExecuteSplit(ctx context.Context, organizationID, actorID uuid.UUID, input *SeaOrderSplitInput) (*SeaOrderSplitEvent, error) {
	if organizationID == uuid.Nil || actorID == uuid.Nil || input == nil || input.OrderID == uuid.Nil {
		return nil, ErrSeaOrderSplitInvalidArgument
	}
	if strings.TrimSpace(input.IdempotencyKey) == "" || strings.TrimSpace(input.RequestFingerprint) == "" {
		return nil, ErrSeaOrderSplitInvalidArgument
	}
	if input.ExpectedVersions == nil ||
		input.ExpectedVersions.OrderVersion == 0 ||
		input.ExpectedVersions.LinkVersion == 0 ||
		input.ExpectedVersions.CurrentHBLVersion == nil ||
		*input.ExpectedVersions.CurrentHBLVersion == 0 {
		return nil, ErrSeaOrderSplitInvalidArgument
	}
	if len(input.Results) < 2 {
		return nil, ErrSeaOrderSplitInvalidArgument
	}
	if err := validateSplitTargetsAndResults(input.Targets, input.Results, input.ExpectedVersions); err != nil {
		return nil, err
	}
	// 任一结果目标不是当前母单时，拆票内嵌改配必须携带外部确认
	needsConfirmation := false
	for _, target := range input.Targets {
		if target.TargetType != SplitTargetTypeCurrent {
			needsConfirmation = true
			break
		}
	}
	if needsConfirmation {
		confirmation, err := ValidateSeaExternalConfirmation(input.Confirmation)
		if err != nil {
			return nil, ErrSeaOrderSplitInvalidArgument
		}
		input.Confirmation = confirmation
	}
	if input.Note != nil {
		trimmed := strings.TrimSpace(*input.Note)
		if utf8.RuneCountInString(trimmed) > 500 {
			return nil, ErrSeaOrderSplitInvalidArgument
		}
		input.Note = &trimmed
	}

	// 1. 先查幂等键并核对指纹；执行命令的可变业务状态统一在事务锁内重验。
	existing, err := uc.repo.GetSplitEventByIdempotencyKey(ctx, organizationID, input.IdempotencyKey)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		if existing.RequestFingerprint != input.RequestFingerprint {
			return nil, ErrSeaOrderSplitIdempotencyConflict
		}
		return existing, nil
	}

	auditResult := "success"
	if isInjectedAuditFailure(ctx) {
		auditResult = "INJECTED_AUDIT_FAILURE"
	}

	audit := &AuditEvent{
		OrganizationID: &organizationID,
		UserID:         &actorID,
		Action:         "order.sea.split",
		Result:         auditResult,
		Details: map[string]string{
			"order.id":        input.OrderID.String(),
			"idempotency_key": input.IdempotencyKey,
		},
	}

	var splitEventID uuid.UUID
	err = uc.transactor.WithinTransaction(ctx, func(txCtx context.Context) error {
		// 2. 事务内二次幂等防并发
		existingInTx, transErr := uc.repo.GetSplitEventByIdempotencyKey(txCtx, organizationID, input.IdempotencyKey)
		if transErr != nil {
			return transErr
		}
		if existingInTx != nil {
			if existingInTx.RequestFingerprint != input.RequestFingerprint {
				return ErrSeaOrderSplitIdempotencyConflict
			}
			splitEventID = existingInTx.ID
			return nil
		}

		// 3. 仓储层执行拆票原子写入
		saved, transErr := uc.repo.ExecuteSplit(txCtx, organizationID, actorID, input, audit)
		if transErr != nil {
			return transErr
		}
		splitEventID = saved.ID
		return nil
	})

	if err != nil {
		// 5. 并发竞态检测：只对明确的幂等唯一冲突做幂等重读，禁止覆盖真实业务错误
		if errors.Is(err, ErrSeaOrderSplitIdempotencyConflict) {
			existingAfter, lookupErr := uc.repo.GetSplitEventByIdempotencyKey(ctx, organizationID, input.IdempotencyKey)
			if lookupErr != nil {
				return nil, lookupErr
			}
			if existingAfter != nil {
				if existingAfter.RequestFingerprint == input.RequestFingerprint {
					return existingAfter, nil
				}
				return nil, ErrSeaOrderSplitIdempotencyConflict
			}
		}
		return nil, err
	}

	// 6. 事务提交后，必须用普通 ctx 从仓储重读最终响应，不能返回 txCtx 内拼装对象
	return uc.repo.GetSplitEvent(ctx, organizationID, input.OrderID, splitEventID)
}

// ComputeAttachmentFingerprint 计算附件引用集合的确定性指纹
func ComputeAttachmentFingerprint(attachments []*SeaOrderSplitAttachmentItem) string {
	if len(attachments) == 0 {
		return "empty"
	}
	items := make([]string, len(attachments))
	for i, a := range attachments {
		items[i] = fmt.Sprintf("%s:%s:%s", a.ID.String(), a.AssetID.String(), a.DocType)
	}
	sort.Strings(items)
	combined := strings.Join(items, ";")
	h := sha256.Sum256([]byte(combined))
	return hex.EncodeToString(h[:])
}
