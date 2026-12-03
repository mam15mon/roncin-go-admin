package data

import (
	"fmt"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
)

type splitPreviewCargoAllocation struct {
	items            map[uuid.UUID]*biz.SeaOrderSplitCargoItem
	total            biz.SeaOrderSplitQuantitySummary
	packagesByResult map[string]int32
	weightsByResult  map[string]decimal.Decimal
	volumesByResult  map[string]decimal.Decimal
	packagesByItem   map[string]map[uuid.UUID]int32
	weightsByItem    map[string]map[uuid.UUID]decimal.Decimal
	volumesByItem    map[string]map[uuid.UUID]decimal.Decimal
}

func validateSplitPreviewCargo(cargoItems []*biz.SeaOrderSplitCargoItem, results []*biz.SeaOrderSplitResultInput, preview *biz.SeaOrderSplitPreview) splitPreviewCargoAllocation {
	cargoMap := make(map[uuid.UUID]*biz.SeaOrderSplitCargoItem, len(cargoItems))
	for _, ci := range cargoItems {
		cargoMap[ci.ID] = ci
	}
	allocatedPkgByItem := make(map[uuid.UUID]int32)
	allocatedWeightByItem := make(map[uuid.UUID]decimal.Decimal)
	allocatedVolByItem := make(map[uuid.UUID]decimal.Decimal)
	for ciID := range cargoMap {
		allocatedWeightByItem[ciID] = decimal.Zero
		allocatedVolByItem[ciID] = decimal.Zero
	}

	resultPkgMap := make(map[string]int32)
	resultWeightMap := make(map[string]decimal.Decimal)
	resultVolMap := make(map[string]decimal.Decimal)
	resCargoPkgByItem := make(map[string]map[uuid.UUID]int32)
	resCargoWtByItem := make(map[string]map[uuid.UUID]decimal.Decimal)
	resCargoVolByItem := make(map[string]map[uuid.UUID]decimal.Decimal)
	for _, res := range results {
		resultWeightMap[res.ClientResultKey] = decimal.Zero
		resultVolMap[res.ClientResultKey] = decimal.Zero
		resCargoPkgByItem[res.ClientResultKey] = make(map[uuid.UUID]int32)
		resCargoWtByItem[res.ClientResultKey] = make(map[uuid.UUID]decimal.Decimal)
		resCargoVolByItem[res.ClientResultKey] = make(map[uuid.UUID]decimal.Decimal)
		for _, ca := range res.CargoAllocations {
			ci, ok := cargoMap[ca.CargoItemID]
			if !ok {
				preview.IsValid = false
				preview.ValidationErrors = append(preview.ValidationErrors, &biz.SeaOrderSplitValidationError{
					Reason:          "CARGO_ITEM_NOT_FOUND",
					Message:         fmt.Sprintf("货物项 %s 不属于原订单", ca.CargoItemID),
					ClientResultKey: res.ClientResultKey,
					CargoItemID:     ca.CargoItemID.String(),
				})
				continue
			}
			if ca.PackageCount < 0 || ca.GrossWeightKg.IsNegative() || ca.VolumeCbm.IsNegative() {
				preview.IsValid = false
				preview.ValidationErrors = append(preview.ValidationErrors, &biz.SeaOrderSplitValidationError{
					Reason:          "CARGO_ITEM_INVALID_QUANTITY",
					Message:         fmt.Sprintf("货物项 %s 分配数量不能为负数", ci.CargoName),
					ClientResultKey: res.ClientResultKey,
					CargoItemID:     ca.CargoItemID.String(),
				})
				continue
			}
			allocatedPkgByItem[ca.CargoItemID] += ca.PackageCount
			allocatedWeightByItem[ca.CargoItemID] = allocatedWeightByItem[ca.CargoItemID].Add(ca.GrossWeightKg)
			allocatedVolByItem[ca.CargoItemID] = allocatedVolByItem[ca.CargoItemID].Add(ca.VolumeCbm)

			resultPkgMap[res.ClientResultKey] += ca.PackageCount
			resultWeightMap[res.ClientResultKey] = resultWeightMap[res.ClientResultKey].Add(ca.GrossWeightKg)
			resultVolMap[res.ClientResultKey] = resultVolMap[res.ClientResultKey].Add(ca.VolumeCbm)

			resCargoPkgByItem[res.ClientResultKey][ca.CargoItemID] += ca.PackageCount
			resCargoWtByItem[res.ClientResultKey][ca.CargoItemID] = resCargoWtByItem[res.ClientResultKey][ca.CargoItemID].Add(ca.GrossWeightKg)
			resCargoVolByItem[res.ClientResultKey][ca.CargoItemID] = resCargoVolByItem[res.ClientResultKey][ca.CargoItemID].Add(ca.VolumeCbm)
		}
	}

	totalAllocatedPkg := int32(0)
	totalAllocatedWeight := decimal.Zero
	totalAllocatedVol := decimal.Zero

	for _, ci := range cargoItems {
		allocPkg := allocatedPkgByItem[ci.ID]
		allocWt := allocatedWeightByItem[ci.ID]
		allocVol := allocatedVolByItem[ci.ID]

		totalAllocatedPkg += allocPkg
		totalAllocatedWeight = totalAllocatedWeight.Add(allocWt)
		totalAllocatedVol = totalAllocatedVol.Add(allocVol)

		diffPkg := ci.PackageCount - allocPkg
		diffWt := ci.GrossWeightKg.Sub(allocWt)
		diffVol := ci.VolumeCbm.Sub(allocVol)

		if diffPkg != 0 || !diffWt.IsZero() || !diffVol.IsZero() {
			preview.ConservationPassed = false
			preview.IsValid = false
			preview.ValidationErrors = append(preview.ValidationErrors, &biz.SeaOrderSplitValidationError{
				Reason:         "QUANTITY_CONSERVATION_FAILED",
				Message:        fmt.Sprintf("货物项 %s 拆票分配与原始总量不守恒", ci.CargoName),
				CargoItemID:    ci.ID.String(),
				BaselineValue:  fmt.Sprintf("pkg:%d, wt:%s, vol:%s", ci.PackageCount, ci.GrossWeightKg.String(), ci.VolumeCbm.String()),
				AllocatedValue: fmt.Sprintf("pkg:%d, wt:%s, vol:%s", allocPkg, allocWt.String(), allocVol.String()),
				DiffValue:      fmt.Sprintf("pkg:%d, wt:%s, vol:%s", diffPkg, diffWt.String(), diffVol.String()),
			})
		}
	}

	// 校验各结果票非空
	for _, res := range results {
		resPkg := resultPkgMap[res.ClientResultKey]
		resWt := resultWeightMap[res.ClientResultKey]
		resVol := resultVolMap[res.ClientResultKey]
		if resPkg <= 0 && resWt.IsZero() && resVol.IsZero() {
			preview.IsValid = false
			reason := "CREATED_ORDER_EMPTY"
			msg := "新票必须分配非零货物"
			if res.ResultRole == biz.ResultRoleOriginal {
				reason = "ORIGINAL_ORDER_EMPTY"
				msg = "原票必须保留非零货物，不可将全部货物拆出"
			}
			preview.ValidationErrors = append(preview.ValidationErrors, &biz.SeaOrderSplitValidationError{
				Reason:          reason,
				Message:         msg,
				ClientResultKey: res.ClientResultKey,
			})
		}
	}

	return splitPreviewCargoAllocation{
		items: cargoMap,
		total: biz.SeaOrderSplitQuantitySummary{
			PackageCount:  totalAllocatedPkg,
			GrossWeightKg: totalAllocatedWeight,
			VolumeCbm:     totalAllocatedVol,
		},
		packagesByResult: resultPkgMap,
		weightsByResult:  resultWeightMap,
		volumesByResult:  resultVolMap,
		packagesByItem:   resCargoPkgByItem,
		weightsByItem:    resCargoWtByItem,
		volumesByItem:    resCargoVolByItem,
	}
}

func validateSplitPreviewContainers(containers []*biz.SeaOrderSplitContainerItem, results []*biz.SeaOrderSplitResultInput, preview *biz.SeaOrderSplitPreview) (map[uuid.UUID]*biz.SeaOrderSplitContainerItem, map[uuid.UUID]string) {
	containerMap := make(map[uuid.UUID]*biz.SeaOrderSplitContainerItem, len(containers))
	for _, c := range containers {
		containerMap[c.ID] = c
	}
	containerToResultKey := make(map[uuid.UUID]string)
	for _, res := range results {
		for _, cid := range res.ContainerIDs {
			c, ok := containerMap[cid]
			if !ok {
				preview.IsValid = false
				preview.ValidationErrors = append(preview.ValidationErrors, &biz.SeaOrderSplitValidationError{
					Reason:          "CONTAINER_NOT_FOUND",
					Message:         fmt.Sprintf("集装箱 %s 不属于当前订单", cid),
					ClientResultKey: res.ClientResultKey,
					ContainerID:     cid.String(),
				})
				continue
			}
			if prevRes, seen := containerToResultKey[cid]; seen {
				preview.IsValid = false
				preview.ValidationErrors = append(preview.ValidationErrors, &biz.SeaOrderSplitValidationError{
					Reason:          "CONTAINER_CROSSES_RESULTS",
					Message:         fmt.Sprintf("集装箱 %s(%s) 被同时分配到 %s 和 %s", c.ContainerNo, cid, prevRes, res.ClientResultKey),
					ClientResultKey: res.ClientResultKey,
					ContainerID:     cid.String(),
				})
			}
			containerToResultKey[cid] = res.ClientResultKey
		}
	}
	for cid, c := range containerMap {
		if _, seen := containerToResultKey[cid]; !seen {
			preview.IsValid = false
			preview.ValidationErrors = append(preview.ValidationErrors, &biz.SeaOrderSplitValidationError{
				Reason:      "CONTAINER_UNASSIGNED",
				Message:     fmt.Sprintf("集装箱 %s(%s) 未被分配到任何结果票", c.ContainerNo, cid),
				ContainerID: cid.String(),
			})
		}
	}
	return containerMap, containerToResultKey
}

func validateSplitPreviewSharedContainers(allocations []*biz.SeaOrderSplitSharedContainerAllocationItem, results []*biz.SeaOrderSplitResultInput, cargo splitPreviewCargoAllocation, preview *biz.SeaOrderSplitPreview) {
	if len(allocations) > 0 {
		sharedMap := make(map[uuid.UUID]*biz.SeaOrderSplitSharedContainerAllocationItem, len(allocations))
		for _, sc := range allocations {
			sharedMap[sc.AllocationID] = sc
		}
		allocPkgByShared := make(map[uuid.UUID]int32)
		allocWtByShared := make(map[uuid.UUID]decimal.Decimal)
		allocVolByShared := make(map[uuid.UUID]decimal.Decimal)
		for aid := range sharedMap {
			allocWtByShared[aid] = decimal.Zero
			allocVolByShared[aid] = decimal.Zero
		}
		for _, res := range results {
			for _, sca := range res.SharedContainerAllocations {
				_, ok := sharedMap[sca.AllocationID]
				if !ok {
					preview.IsValid = false
					preview.ValidationErrors = append(preview.ValidationErrors, &biz.SeaOrderSplitValidationError{
						Reason:          "SHARED_ALLOCATION_NOT_FOUND",
						Message:         fmt.Sprintf("共享箱分配 %s 不属于当前订单", sca.AllocationID),
						ClientResultKey: res.ClientResultKey,
					})
					continue
				}
				if sca.PackageCount < 0 || sca.GrossWeightKg.IsNegative() || sca.VolumeCbm.IsNegative() {
					preview.IsValid = false
					preview.ValidationErrors = append(preview.ValidationErrors, &biz.SeaOrderSplitValidationError{
						Reason:          "SHARED_ALLOCATION_INVALID_QUANTITY",
						Message:         fmt.Sprintf("共享箱分配 %s 数量不能为负数", sca.AllocationID),
						ClientResultKey: res.ClientResultKey,
					})
					continue
				}
				allocPkgByShared[sca.AllocationID] += sca.PackageCount
				allocWtByShared[sca.AllocationID] = allocWtByShared[sca.AllocationID].Add(sca.GrossWeightKg)
				allocVolByShared[sca.AllocationID] = allocVolByShared[sca.AllocationID].Add(sca.VolumeCbm)
			}
		}
		for _, sc := range allocations {
			aPkg := allocPkgByShared[sc.AllocationID]
			aWt := allocWtByShared[sc.AllocationID]
			aVol := allocVolByShared[sc.AllocationID]
			if aPkg != sc.PackageCount || !aWt.Equal(sc.GrossWeightKg) || !aVol.Equal(sc.VolumeCbm) {
				preview.ConservationPassed = false
				preview.IsValid = false
				preview.ValidationErrors = append(preview.ValidationErrors, &biz.SeaOrderSplitValidationError{
					Reason:         "SHARED_ALLOCATION_CONSERVATION_FAILED",
					Message:        fmt.Sprintf("共享箱分配 %s(%s) 拆票后与原始总量不守恒", sc.ContainerNo, sc.AllocationID),
					BaselineValue:  fmt.Sprintf("pkg:%d, wt:%s, vol:%s", sc.PackageCount, sc.GrossWeightKg.String(), sc.VolumeCbm.String()),
					AllocatedValue: fmt.Sprintf("pkg:%d, wt:%s, vol:%s", aPkg, aWt.String(), aVol.String()),
					DiffValue:      fmt.Sprintf("pkg:%d, wt:%s, vol:%s", sc.PackageCount-aPkg, sc.GrossWeightKg.Sub(aWt).String(), sc.VolumeCbm.Sub(aVol).String()),
				})
			}
		}

		// 交叉守恒：每个结果票内，共享箱分配合计不得超过该结果分到的同一来源货物件重尺，
		// 防止货物与共享箱两套全局守恒各自通过但结果票内部超分。
		resSharedPkgByItem := make(map[string]map[uuid.UUID]int32)
		resSharedWtByItem := make(map[string]map[uuid.UUID]decimal.Decimal)
		resSharedVolByItem := make(map[string]map[uuid.UUID]decimal.Decimal)
		for _, res := range results {
			resSharedPkgByItem[res.ClientResultKey] = make(map[uuid.UUID]int32)
			resSharedWtByItem[res.ClientResultKey] = make(map[uuid.UUID]decimal.Decimal)
			resSharedVolByItem[res.ClientResultKey] = make(map[uuid.UUID]decimal.Decimal)
			for _, sca := range res.SharedContainerAllocations {
				orig, ok := sharedMap[sca.AllocationID]
				if !ok {
					continue
				}
				resSharedPkgByItem[res.ClientResultKey][orig.CargoItemID] += sca.PackageCount
				resSharedWtByItem[res.ClientResultKey][orig.CargoItemID] = resSharedWtByItem[res.ClientResultKey][orig.CargoItemID].Add(sca.GrossWeightKg)
				resSharedVolByItem[res.ClientResultKey][orig.CargoItemID] = resSharedVolByItem[res.ClientResultKey][orig.CargoItemID].Add(sca.VolumeCbm)
			}
		}
		for _, res := range results {
			for ciID, sharedPkg := range resSharedPkgByItem[res.ClientResultKey] {
				sharedWt := resSharedWtByItem[res.ClientResultKey][ciID]
				sharedVol := resSharedVolByItem[res.ClientResultKey][ciID]
				cargoPkg := cargo.packagesByItem[res.ClientResultKey][ciID]
				cargoWt := cargo.weightsByItem[res.ClientResultKey][ciID]
				cargoVol := cargo.volumesByItem[res.ClientResultKey][ciID]
				if sharedPkg > cargoPkg || sharedWt.GreaterThan(cargoWt) || sharedVol.GreaterThan(cargoVol) {
					preview.ConservationPassed = false
					preview.IsValid = false
					ciName := ""
					if ci, ok := cargo.items[ciID]; ok {
						ciName = ci.CargoName
					}
					preview.ValidationErrors = append(preview.ValidationErrors, &biz.SeaOrderSplitValidationError{
						Reason:          "SHARED_ALLOCATION_EXCEEDS_RESULT_CARGO",
						Message:         fmt.Sprintf("结果票 %s 中货物项 %s 的共享箱分配(件:%d 重:%s 尺:%s)超过该票分到的货物(件:%d 重:%s 尺:%s)", res.ClientResultKey, ciName, sharedPkg, sharedWt.String(), sharedVol.String(), cargoPkg, cargoWt.String(), cargoVol.String()),
						ClientResultKey: res.ClientResultKey,
						CargoItemID:     ciID.String(),
						BaselineValue:   fmt.Sprintf("pkg:%d, wt:%s, vol:%s", cargoPkg, cargoWt.String(), cargoVol.String()),
						AllocatedValue:  fmt.Sprintf("pkg:%d, wt:%s, vol:%s", sharedPkg, sharedWt.String(), sharedVol.String()),
					})
				}
			}
		}
	}
}

func validateSplitPreviewFees(fees []*biz.SeaOrderSplitDraftFeeItem, results []*biz.SeaOrderSplitResultInput, preview *biz.SeaOrderSplitPreview) {
	// 校验未建账费用：每笔费用必须恰好分配到 1 个结果票
	feeMap := make(map[uuid.UUID]*biz.SeaOrderSplitDraftFeeItem)
	for _, f := range fees {
		feeMap[f.ID] = f
	}
	feeToResultKey := make(map[uuid.UUID]string)
	for _, res := range results {
		for _, feeID := range res.DraftFeeIDs {
			if _, exists := feeMap[feeID]; !exists {
				preview.IsValid = false
				preview.ValidationErrors = append(preview.ValidationErrors, &biz.SeaOrderSplitValidationError{
					Reason:          "FEE_NOT_FOUND",
					Message:         fmt.Sprintf("费用 %s 不属于当前订单或非未建账状态", feeID),
					ClientResultKey: res.ClientResultKey,
					FeeID:           feeID.String(),
				})
				continue
			}
			if prevKey, exists := feeToResultKey[feeID]; exists {
				preview.IsValid = false
				preview.ValidationErrors = append(preview.ValidationErrors, &biz.SeaOrderSplitValidationError{
					Reason:          "FEE_CROSSES_RESULTS",
					Message:         fmt.Sprintf("费用 %s 被同时分配到 %s 和 %s", feeID, prevKey, res.ClientResultKey),
					ClientResultKey: res.ClientResultKey,
					FeeID:           feeID.String(),
				})
			}
			feeToResultKey[feeID] = res.ClientResultKey
		}
	}
	for feeID := range feeMap {
		if _, exists := feeToResultKey[feeID]; !exists {
			preview.IsValid = false
			preview.ValidationErrors = append(preview.ValidationErrors, &biz.SeaOrderSplitValidationError{
				Reason:  "FEE_UNASSIGNED",
				Message: fmt.Sprintf("未建账费用 %s 未被分配到任何结果票", feeID),
				FeeID:   feeID.String(),
			})
		}
	}
}
