package data

import (
	"context"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	orderent "github.com/roncin/roncin-go-admin/server/internal/data/ent/order"
	seahousebillent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seahousebill"
	seamasterbillent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seamasterbill"
	seamasterbillorderlinkent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seamasterbillorderlink"
)

func (r *seaOrderChangeRepo) PreviewSplit(ctx context.Context, organizationID uuid.UUID, input *biz.SeaOrderSplitInput) (*biz.SeaOrderSplitPreview, error) {
	splitCtx, err := r.GetSplitContext(ctx, organizationID, input.OrderID)
	if err != nil {
		return nil, err
	}
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	if err := validateSplitPreviewTargets(ctx, client, organizationID, input.Targets); err != nil {
		return nil, err
	}

	preview := &biz.SeaOrderSplitPreview{
		IsValid:            true,
		ConservationPassed: true,
		ValidationErrors:   []*biz.SeaOrderSplitValidationError{},
	}
	// 订单业务内容门禁：锁定/终止流程/终止订单在预览阶段即写入 ORDER_GATE
	// 原因（与 Execute 的 409 门禁同源）；预览照常返回，不升级为错误。
	sourceOrder, gateQueryErr := client.Order.Query().
		Where(orderent.IDEQ(input.OrderID), orderent.OrganizationIDEQ(organizationID)).
		Only(ctx)
	if gateQueryErr != nil {
		return nil, mapEntError(gateQueryErr, biz.ErrOrderNotFound, nil)
	}
	if gateErr := ensureOrderBusinessContentEditable(ctx, client.User, sourceOrder); gateErr != nil {
		preview.IsValid = false
		preview.ValidationErrors = append(preview.ValidationErrors, &biz.SeaOrderSplitValidationError{
			Reason:  "ORDER_GATE",
			Message: "订单 " + sourceOrder.OrderNo + " " + orderBusinessEditBlockReason(gateErr),
		})
	}
	actions, err := r.GetChangeActions(ctx, organizationID, input.OrderID)
	if err != nil {
		return nil, err
	}
	if !actions.CanSplit {
		preview.IsValid = false
		for _, reason := range actions.SplitBlockedReasons {
			preview.ValidationErrors = append(preview.ValidationErrors, &biz.SeaOrderSplitValidationError{
				Reason:  "SPLIT_BLOCKED",
				Message: reason,
			})
		}
	}

	validateSplitPreviewResultRoles(input.Results, preview)
	preview.Baseline = summarizeSplitPreviewBaseline(splitCtx)
	validateSplitPreviewHouseBills(ctx, client, organizationID, input, splitCtx, preview)

	cargo := validateSplitPreviewCargo(splitCtx.CargoItems, input.Results, preview)
	containerMap, containerToResultKey := validateSplitPreviewContainers(splitCtx.Containers, input.Results, preview)
	validateSplitPreviewSharedContainers(splitCtx.SharedContainerAllocations, input.Results, cargo, preview)
	validateSplitPreviewFees(splitCtx.DraftFees, input.Results, preview)

	resultPreviews, err := summarizeSplitPreviewResults(splitCtx, input, cargo, containerMap, containerToResultKey)
	if err != nil {
		return nil, err
	}

	preview.Allocated = biz.SeaOrderSplitQuantitySummary{
		PackageCount:   cargo.total.PackageCount,
		GrossWeightKg:  cargo.total.GrossWeightKg,
		VolumeCbm:      cargo.total.VolumeCbm,
		ContainerCount: preview.Baseline.ContainerCount,
		HouseBillCount: int32(len(input.Results)),
		FeeCount:       preview.Baseline.FeeCount,
	}

	remainingPkg := preview.Baseline.PackageCount - cargo.total.PackageCount
	remainingWeight := preview.Baseline.GrossWeightKg.Sub(cargo.total.GrossWeightKg)
	remainingVol := preview.Baseline.VolumeCbm.Sub(cargo.total.VolumeCbm)
	preview.Remaining = biz.SeaOrderSplitQuantitySummary{
		PackageCount:  remainingPkg,
		GrossWeightKg: remainingWeight,
		VolumeCbm:     remainingVol,
	}

	preview.Results = resultPreviews
	return preview, nil
}

func validateSplitPreviewTargets(ctx context.Context, client *ent.Client, organizationID uuid.UUID, targets []*biz.SeaOrderSplitTargetInput) error {
	for _, target := range targets {
		if target.TargetType == biz.SplitTargetTypeCandidate {
			candidate, queryErr := client.SeaMasterBill.Query().
				Where(
					seamasterbillent.IDEQ(*target.CandidateID),
					seamasterbillent.BusinessTypeEQ("SE"), seamasterbillent.OrganizationIDEQ(organizationID),
				).
				WithOrderLinks(func(lq *ent.SeaMasterBillOrderLinkQuery) {
					lq.Where(seamasterbillorderlinkent.StatusEQ(seamasterbillorderlinkent.StatusACTIVE)).
						WithTransportExecution()
				}).
				Only(ctx)
			if queryErr != nil {
				if ent.IsNotFound(queryErr) {
					return biz.ErrSeaOrderSplitVersionConflict
				}
				return queryErr
			}
			if err := validateSeaMasterMemberIdentities(ctx, client, organizationID, candidate.ID, candidate.Edges.OrderLinks); err != nil {
				return err
			}
			var candidateTE *ent.SeaTransportExecution
			for _, l := range candidate.Edges.OrderLinks {
				if l.Edges.TransportExecution != nil {
					candidateTE = l.Edges.TransportExecution
					break
				}
			}
			if candidateTE == nil ||
				candidate.Status != seamasterbillent.StatusDRAFT ||
				candidate.Version != *target.CandidateVersion ||
				candidateTE.ID != *target.CandidateTEID ||
				candidateTE.Version != *target.CandidateTEVersion {
				return biz.ErrSeaOrderSplitVersionConflict
			}
			if !seaMasterBillShippingLineConsistent(candidate, candidateTE) {
				return biz.MetadataError(biz.ErrSeaOrderSplitBlocked, map[string]string{
					"reason": "CANDIDATE_MBL_SHIPPING_LINE_INCONSISTENT",
				})
			}
			if candidate.ShippingLineID != *target.ShippingLineID {
				return biz.MetadataError(biz.ErrSeaOrderSplitBlocked, map[string]string{
					"reason": "CANDIDATE_MBL_INPUT_MISMATCH",
				})
			}
			shippingLineEnabled, queryErr := enabledShippingLineExists(ctx, client, organizationID, candidate.ShippingLineID, false)
			if queryErr != nil {
				return queryErr
			}
			if !shippingLineEnabled {
				return biz.MetadataError(biz.ErrSeaOrderSplitBlocked, map[string]string{
					"reason": "CANDIDATE_MBL_SHIPPING_LINE_UNAVAILABLE",
				})
			}
		} else if target.TargetType == biz.SplitTargetTypeNew {
			if _, err := validateNewMasterBillInput(ctx, client, organizationID, target, false); err != nil {
				return err
			}
		}
	}
	return nil
}

func validateSplitPreviewResultRoles(results []*biz.SeaOrderSplitResultInput, preview *biz.SeaOrderSplitPreview) {
	originalCount := 0
	createdCount := 0
	resultKeys := make(map[string]struct{})
	for _, res := range results {
		if _, exists := resultKeys[res.ClientResultKey]; exists {
			preview.IsValid = false
			preview.ValidationErrors = append(preview.ValidationErrors, &biz.SeaOrderSplitValidationError{
				Reason:          "DUPLICATE_RESULT_KEY",
				Message:         fmt.Sprintf("客户端结果键 %s 重复", res.ClientResultKey),
				ClientResultKey: res.ClientResultKey,
			})
		}
		resultKeys[res.ClientResultKey] = struct{}{}

		if res.ResultRole == biz.ResultRoleOriginal {
			originalCount++
		} else if res.ResultRole == biz.ResultRoleCreated {
			createdCount++
		} else {
			preview.IsValid = false
			preview.ValidationErrors = append(preview.ValidationErrors, &biz.SeaOrderSplitValidationError{
				Reason:          "INVALID_RESULT_ROLE",
				Message:         fmt.Sprintf("未知的结果角色 %s", res.ResultRole),
				ClientResultKey: res.ClientResultKey,
			})
		}
	}

	if originalCount != 1 || createdCount < 1 {
		preview.IsValid = false
		preview.ValidationErrors = append(preview.ValidationErrors, &biz.SeaOrderSplitValidationError{
			Reason:  "INVALID_RESULT_COUNT",
			Message: "拆票结果必须包含且仅包含 1 个原票(ORIGINAL)和至少 1 个新票(CREATED)",
		})
	}
}

func validateSplitPreviewHouseBills(ctx context.Context, client *ent.Client, organizationID uuid.UUID, input *biz.SeaOrderSplitInput, splitCtx *biz.SeaOrderSplitContext, preview *biz.SeaOrderSplitPreview) {
	// 校验分单号（与 ExecuteSplit 批次内一号一案同口径：请求内按目标
	// 批次去重；目标为已有主单时按（目标主单, 规范化分单号）查重，含作废行；
	// 新主单目标为全新空批次，无需查库。组织级排重已随全局唯一索引撤销移除，
	// 跨批次重号合法。）
	targetBatchKeys := make(map[string]string)
	targetBatchMbls := make(map[string]*uuid.UUID)
	for _, target := range input.Targets {
		switch target.TargetType {
		case biz.SplitTargetTypeCurrent:
			if splitCtx.CurrentMasterBill != nil {
				mblID := splitCtx.CurrentMasterBill.MasterBillID
				targetBatchKeys[target.ClientTargetKey] = "mbl:" + mblID.String()
				targetBatchMbls[target.ClientTargetKey] = &mblID
			} else {
				targetBatchKeys[target.ClientTargetKey] = "current:" + target.ClientTargetKey
			}
		case biz.SplitTargetTypeCandidate:
			if target.CandidateID != nil {
				mblID := *target.CandidateID
				targetBatchKeys[target.ClientTargetKey] = "mbl:" + mblID.String()
				targetBatchMbls[target.ClientTargetKey] = &mblID
			} else {
				targetBatchKeys[target.ClientTargetKey] = "candidate:" + target.ClientTargetKey
			}
		default: // NEW：全新批次
			targetBatchKeys[target.ClientTargetKey] = "new:" + target.ClientTargetKey
		}
	}
	seenHouseNos := make(map[string]string)
	if splitCtx.CurrentHouseBill != nil {
		normCurrent, err := biz.NormalizeSeaHouseNo(splitCtx.CurrentHouseBill.HouseNo)
		if err == nil {
			for _, res := range input.Results {
				if res.ResultRole == biz.ResultRoleOriginal {
					if batchKey, ok := targetBatchKeys[res.ClientTargetKey]; ok {
						seenHouseNos[batchKey+"|"+normCurrent] = "ORIGINAL"
					}
					break
				}
			}
		}
	}
	for _, res := range input.Results {
		if res.ResultRole == biz.ResultRoleCreated {
			if splitCtx.DocumentStructure == string(seamasterbillorderlinkent.DocumentStructureHOUSE) {
				if res.HouseBill == nil || strings.TrimSpace(res.HouseBill.HouseNo) == "" {
					preview.IsValid = false
					preview.ValidationErrors = append(preview.ValidationErrors, &biz.SeaOrderSplitValidationError{
						Reason:          "HOUSE_BILL_REQUIRED",
						Message:         fmt.Sprintf("新票 %s 必须提供分单号", res.ClientResultKey),
						ClientResultKey: res.ClientResultKey,
					})
				} else {
					normNo, err := biz.NormalizeSeaHouseNo(res.HouseBill.HouseNo)
					if err != nil {
						preview.IsValid = false
						preview.ValidationErrors = append(preview.ValidationErrors, &biz.SeaOrderSplitValidationError{
							Reason:          "HOUSE_BILL_INVALID",
							Message:         fmt.Sprintf("新票 %s 分单号不合法: %v", res.ClientResultKey, err),
							ClientResultKey: res.ClientResultKey,
						})
					} else {
						batchKey := targetBatchKeys[res.ClientTargetKey]
						if prevRes, seen := seenHouseNos[batchKey+"|"+normNo]; seen {
							preview.IsValid = false
							preview.ValidationErrors = append(preview.ValidationErrors, &biz.SeaOrderSplitValidationError{
								Reason:          "HOUSE_BILL_DUPLICATE",
								Message:         fmt.Sprintf("分单号 %s 在目标批次内重复 (与 %s 冲突)", res.HouseBill.HouseNo, prevRes),
								ClientResultKey: res.ClientResultKey,
							})
						} else {
							seenHouseNos[batchKey+"|"+normNo] = res.ClientResultKey
							// 目标为已有主单批次时与库中既有行（含作废）比对。
							if batchMblID := targetBatchMbls[res.ClientTargetKey]; batchMblID != nil {
								exists, qErr := client.SeaHouseBill.Query().Where(
									seahousebillent.OrganizationIDEQ(organizationID),
									seahousebillent.MasterBillIDEQ(*batchMblID),
									seahousebillent.NormalizedHouseNoEQ(normNo),
								).Exist(ctx)
								if qErr == nil && exists {
									preview.IsValid = false
									preview.ValidationErrors = append(preview.ValidationErrors, &biz.SeaOrderSplitValidationError{
										Reason:          "HOUSE_BILL_EXISTS",
										Message:         fmt.Sprintf("分单号 %s 在该主单批次内已存在（含作废）", res.HouseBill.HouseNo),
										ClientResultKey: res.ClientResultKey,
									})
								}
							}
						}
					}
					if res.HouseBill.IssuerSource == "" {
						preview.IsValid = false
						preview.ValidationErrors = append(preview.ValidationErrors, &biz.SeaOrderSplitValidationError{
							Reason:          "HOUSE_BILL_ISSUER_REQUIRED",
							Message:         fmt.Sprintf("新票 %s 必须提供分单签发来源", res.ClientResultKey),
							ClientResultKey: res.ClientResultKey,
						})
					}
				}
			}
		}
	}
}

func summarizeSplitPreviewBaseline(splitCtx *biz.SeaOrderSplitContext) biz.SeaOrderSplitQuantitySummary {
	baselinePkg := int32(0)
	baselineWeight := decimal.Zero
	baselineVol := decimal.Zero
	for _, ci := range splitCtx.CargoItems {
		baselinePkg += ci.PackageCount
		baselineWeight = baselineWeight.Add(ci.GrossWeightKg)
		baselineVol = baselineVol.Add(ci.VolumeCbm)
	}
	hbCount := int32(0)
	if splitCtx.CurrentHouseBill != nil {
		hbCount = 1
	}
	return biz.SeaOrderSplitQuantitySummary{
		PackageCount:   baselinePkg,
		GrossWeightKg:  baselineWeight,
		VolumeCbm:      baselineVol,
		ContainerCount: int32(len(splitCtx.Containers)),
		HouseBillCount: hbCount,
		FeeCount:       int32(len(splitCtx.DraftFees)),
	}
}

func summarizeSplitPreviewResults(
	splitCtx *biz.SeaOrderSplitContext,
	input *biz.SeaOrderSplitInput,
	cargo splitPreviewCargoAllocation,
	containerMap map[uuid.UUID]*biz.SeaOrderSplitContainerItem,
	containerToResultKey map[uuid.UUID]string,
) ([]*biz.SeaOrderSplitPreviewResultItem, error) {
	targetMap := make(map[string]*biz.SeaOrderSplitTargetInput, len(input.Targets))
	for _, t := range input.Targets {
		if t != nil {
			targetMap[t.ClientTargetKey] = t
		}
	}

	resultPreviews := make([]*biz.SeaOrderSplitPreviewResultItem, 0, len(input.Results))
	for _, res := range input.Results {
		target := targetMap[res.ClientTargetKey]
		if target == nil {
			return nil, biz.ErrSeaOrderSplitInvalidArgument
		}

		resPkg := cargo.packagesByResult[res.ClientResultKey]
		resWeight := cargo.weightsByResult[res.ClientResultKey]
		resVol := cargo.volumesByResult[res.ClientResultKey]

		resContainersCount := int32(0)
		resContainerSpecCounts := make(map[uuid.UUID]int32)
		for cID, rKey := range containerToResultKey {
			if rKey == res.ClientResultKey {
				resContainersCount++
				if c, ok := containerMap[cID]; ok {
					resContainerSpecCounts[c.ContainerSpecID]++
				}
			}
		}

		var containerPlans []*biz.SeaOrderSplitContainerPlanItem
		for _, plan := range splitCtx.ContainerPlans {
			actualInThisRes := resContainerSpecCounts[plan.ContainerSpecID]
			var calculatedQuantity int32
			if res.ResultRole == biz.ResultRoleCreated {
				calculatedQuantity = actualInThisRes
			} else {
				totalActualForSpec := int32(0)
				for _, c := range splitCtx.Containers {
					if c.ContainerSpecID == plan.ContainerSpecID {
						totalActualForSpec++
					}
				}
				unallocatedPlan := plan.Quantity - totalActualForSpec
				if unallocatedPlan < 0 {
					unallocatedPlan = 0
				}
				calculatedQuantity = actualInThisRes + unallocatedPlan
			}

			if calculatedQuantity > 0 {
				containerPlans = append(containerPlans, &biz.SeaOrderSplitContainerPlanItem{
					ContainerSpecID:   plan.ContainerSpecID,
					ContainerSpecName: plan.ContainerSpecName,
					Quantity:          calculatedQuantity,
				})
			}
		}

		bookingNotes := splitCtx.BookingNotes
		if res.BookingNotes != nil {
			bookingNotes = *res.BookingNotes
		}
		operationNotes := splitCtx.OperationNotes
		if res.OperationNotes != nil {
			operationNotes = *res.OperationNotes
		}
		allocationNotes := ""
		if res.AllocationNotes != nil {
			allocationNotes = *res.AllocationNotes
		} else if target.TargetType == biz.SplitTargetTypeCurrent {
			allocationNotes = splitCtx.AllocationNotes
		}

		var houseNo *string
		hbCount := int32(0)
		if splitCtx.DocumentStructure == string(seamasterbillorderlinkent.DocumentStructureHOUSE) {
			hbCount = 1
			if res.ResultRole == biz.ResultRoleOriginal {
				if splitCtx.CurrentHouseBill != nil {
					hNo := splitCtx.CurrentHouseBill.HouseNo
					houseNo = &hNo
				}
			} else if res.HouseBill != nil {
				hNo := res.HouseBill.HouseNo
				houseNo = &hNo
			}
		}

		resultPreviews = append(resultPreviews, &biz.SeaOrderSplitPreviewResultItem{
			ClientResultKey:     res.ClientResultKey,
			ResultRole:          res.ResultRole,
			ClientTargetKey:     res.ClientTargetKey,
			PackageCount:        resPkg,
			GrossWeightKg:       resWeight,
			VolumeCbm:           resVol,
			ContainerCount:      resContainersCount,
			HouseBillCount:      hbCount,
			FeeCount:            int32(len(res.DraftFeeIDs)),
			AttachmentCount:     int32(len(res.AttachmentReferenceIDs)),
			ContainerPlans:      containerPlans,
			InternalReferenceNo: res.InternalReferenceNo,
			BookingNotes:        bookingNotes,
			AllocationNotes:     allocationNotes,
			OperationNotes:      operationNotes,
			HouseNo:             houseNo,
		})
	}
	return resultPreviews, nil
}
