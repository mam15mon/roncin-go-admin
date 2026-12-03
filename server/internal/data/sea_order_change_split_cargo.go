package data

import (
	"context"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
)

type seaOrderSplitCargoTotals struct {
	pkg    int
	weight decimal.Decimal
	vol    decimal.Decimal
}

// 按结果票和原货物项记录件重尺，供共享箱分配交叉校验。
type seaOrderSplitCargoByItem struct {
	packages map[string]map[uuid.UUID]int
	weights  map[string]map[uuid.UUID]decimal.Decimal
	volumes  map[string]map[uuid.UUID]decimal.Decimal
}

func (s *seaOrderSplitExecContext) validateCargoAssignments() error {
	s.results.cargoTotals = make(map[string]*seaOrderSplitCargoTotals)
	for _, res := range s.input.Results {
		s.results.cargoTotals[res.ClientResultKey] = &seaOrderSplitCargoTotals{
			weight: decimal.Zero,
			vol:    decimal.Zero,
		}
	}

	allocPkgByItem := make(map[uuid.UUID]int)
	allocWtByItem := make(map[uuid.UUID]decimal.Decimal)
	allocVolByItem := make(map[uuid.UUID]decimal.Decimal)
	for _, ci := range s.locked.cargoItems {
		allocWtByItem[ci.ID] = decimal.Zero
		allocVolByItem[ci.ID] = decimal.Zero
	}
	byItem := seaOrderSplitCargoByItem{
		packages: make(map[string]map[uuid.UUID]int),
		weights:  make(map[string]map[uuid.UUID]decimal.Decimal),
		volumes:  make(map[string]map[uuid.UUID]decimal.Decimal),
	}

	for _, res := range s.input.Results {
		rs := s.results.cargoTotals[res.ClientResultKey]
		byItem.packages[res.ClientResultKey] = make(map[uuid.UUID]int)
		byItem.weights[res.ClientResultKey] = make(map[uuid.UUID]decimal.Decimal)
		byItem.volumes[res.ClientResultKey] = make(map[uuid.UUID]decimal.Decimal)
		for _, ca := range res.CargoAllocations {
			if _, ok := allocWtByItem[ca.CargoItemID]; !ok {
				return biz.MetadataError(biz.ErrSeaOrderSplitInvalidArgument, map[string]string{
					"reason":        "CARGO_ITEM_NOT_FOUND",
					"cargo_item_id": ca.CargoItemID.String(),
				})
			}
			if ca.PackageCount < 0 || ca.GrossWeightKg.IsNegative() || ca.VolumeCbm.IsNegative() {
				return biz.MetadataError(biz.ErrSeaOrderSplitInvalidArgument, map[string]string{
					"reason":        "CARGO_ITEM_INVALID_QUANTITY",
					"cargo_item_id": ca.CargoItemID.String(),
				})
			}
			allocPkgByItem[ca.CargoItemID] += int(ca.PackageCount)
			allocWtByItem[ca.CargoItemID] = allocWtByItem[ca.CargoItemID].Add(ca.GrossWeightKg)
			allocVolByItem[ca.CargoItemID] = allocVolByItem[ca.CargoItemID].Add(ca.VolumeCbm)

			rs.pkg += int(ca.PackageCount)
			rs.weight = rs.weight.Add(ca.GrossWeightKg)
			rs.vol = rs.vol.Add(ca.VolumeCbm)

			byItem.packages[res.ClientResultKey][ca.CargoItemID] += int(ca.PackageCount)
			byItem.weights[res.ClientResultKey][ca.CargoItemID] = byItem.weights[res.ClientResultKey][ca.CargoItemID].Add(ca.GrossWeightKg)
			byItem.volumes[res.ClientResultKey][ca.CargoItemID] = byItem.volumes[res.ClientResultKey][ca.CargoItemID].Add(ca.VolumeCbm)
		}
	}

	for _, ci := range s.locked.cargoItems {
		ciAllocPkg := allocPkgByItem[ci.ID]
		ciAllocWeight := allocWtByItem[ci.ID]
		ciAllocVol := allocVolByItem[ci.ID]

		ciWeightDec := decimal.NewFromFloat(ci.GrossWeightKg)
		ciVolDec := decimal.NewFromFloat(ci.VolumeCbm)

		if ciAllocPkg != ci.PackageCount || !ciAllocWeight.Equal(ciWeightDec) || !ciAllocVol.Equal(ciVolDec) {
			return biz.MetadataError(biz.ErrSeaOrderSplitConservationFailed, map[string]string{
				"reason":        "QUANTITY_CONSERVATION_FAILED",
				"cargo_item_id": ci.ID.String(),
			})
		}
	}

	for resKey, rs := range s.results.cargoTotals {
		if rs.pkg <= 0 && rs.weight.IsZero() && rs.vol.IsZero() {
			return biz.MetadataError(biz.ErrSeaOrderSplitInvalidArgument, map[string]string{
				"reason":            "EMPTY_RESULT_NOT_ALLOWED",
				"client_result_key": resKey,
			})
		}
	}

	return s.validateSharedAllocations(byItem)
}

func (s *seaOrderSplitExecContext) validateSharedAllocations(byItem seaOrderSplitCargoByItem) error {
	if len(s.locked.sharedAllocations) == 0 {
		return nil
	}

	allocPkgByShared := make(map[uuid.UUID]int)
	allocWtByShared := make(map[uuid.UUID]decimal.Decimal)
	allocVolByShared := make(map[uuid.UUID]decimal.Decimal)
	for _, sa := range s.locked.sharedAllocations {
		allocWtByShared[sa.ID] = decimal.Zero
		allocVolByShared[sa.ID] = decimal.Zero
	}
	resSharedPkgByItem := make(map[string]map[uuid.UUID]int)
	resSharedWtByItem := make(map[string]map[uuid.UUID]decimal.Decimal)
	resSharedVolByItem := make(map[string]map[uuid.UUID]decimal.Decimal)
	for _, res := range s.input.Results {
		resSharedPkgByItem[res.ClientResultKey] = make(map[uuid.UUID]int)
		resSharedWtByItem[res.ClientResultKey] = make(map[uuid.UUID]decimal.Decimal)
		resSharedVolByItem[res.ClientResultKey] = make(map[uuid.UUID]decimal.Decimal)
		for _, sca := range res.SharedContainerAllocations {
			origAlloc, exists := s.locked.sharedAllocationsByID[sca.AllocationID]
			if !exists {
				return biz.MetadataError(biz.ErrSeaOrderSplitInvalidArgument, map[string]string{
					"reason":        "SHARED_ALLOCATION_NOT_FOUND",
					"allocation_id": sca.AllocationID.String(),
				})
			}
			if sca.PackageCount < 0 || sca.GrossWeightKg.IsNegative() || sca.VolumeCbm.IsNegative() {
				return biz.MetadataError(biz.ErrSeaOrderSplitInvalidArgument, map[string]string{
					"reason":        "SHARED_ALLOCATION_INVALID_QUANTITY",
					"allocation_id": sca.AllocationID.String(),
				})
			}
			allocPkgByShared[sca.AllocationID] += int(sca.PackageCount)
			allocWtByShared[sca.AllocationID] = allocWtByShared[sca.AllocationID].Add(sca.GrossWeightKg)
			allocVolByShared[sca.AllocationID] = allocVolByShared[sca.AllocationID].Add(sca.VolumeCbm)

			resSharedPkgByItem[res.ClientResultKey][origAlloc.CargoItemID] += int(sca.PackageCount)
			resSharedWtByItem[res.ClientResultKey][origAlloc.CargoItemID] = resSharedWtByItem[res.ClientResultKey][origAlloc.CargoItemID].Add(sca.GrossWeightKg)
			resSharedVolByItem[res.ClientResultKey][origAlloc.CargoItemID] = resSharedVolByItem[res.ClientResultKey][origAlloc.CargoItemID].Add(sca.VolumeCbm)
		}
	}
	for _, sa := range s.locked.sharedAllocations {
		sPkg := allocPkgByShared[sa.ID]
		sWt := allocWtByShared[sa.ID]
		sVol := allocVolByShared[sa.ID]
		saWt, _ := decimal.NewFromString(sa.GrossWeightKg)
		saVol, _ := decimal.NewFromString(sa.VolumeCbm)
		if sPkg != sa.PackageCount || !sWt.Equal(saWt) || !sVol.Equal(saVol) {
			return biz.MetadataError(biz.ErrSeaOrderSplitConservationFailed, map[string]string{
				"reason":        "SHARED_ALLOCATION_CONSERVATION_FAILED",
				"allocation_id": sa.ID.String(),
			})
		}
	}
	// 3.2 交叉守恒：每个结果票内，共享箱分配合计不得超过该结果分到的同一来源货物件重尺。
	for resKey, itemPkg := range resSharedPkgByItem {
		for ciID, sharedPkg := range itemPkg {
			sharedWt := resSharedWtByItem[resKey][ciID]
			sharedVol := resSharedVolByItem[resKey][ciID]
			cargoPkg := byItem.packages[resKey][ciID]
			cargoWt := byItem.weights[resKey][ciID]
			cargoVol := byItem.volumes[resKey][ciID]
			if sharedPkg > cargoPkg || sharedWt.GreaterThan(cargoWt) || sharedVol.GreaterThan(cargoVol) {
				return biz.MetadataError(biz.ErrSeaOrderSplitConservationFailed, map[string]string{
					"reason":            "SHARED_ALLOCATION_EXCEEDS_RESULT_CARGO",
					"client_result_key": resKey,
					"cargo_item_id":     ciID.String(),
				})
			}
		}
	}
	return nil
}

func (s *seaOrderSplitExecContext) splitCargoAndContainers(ctx context.Context) error {
	if err := s.moveContainers(ctx); err != nil {
		return err
	}

	s.results.cargoIDMaps = make(map[string]map[string]string)
	s.results.retainedCargoIDs = make(map[string][]string)
	s.results.allocationIDMaps = make(map[string]map[string]string)
	for _, res := range s.input.Results {
		s.results.cargoIDMaps[res.ClientResultKey] = make(map[string]string)
		s.results.retainedCargoIDs[res.ClientResultKey] = make([]string, 0)
		s.results.allocationIDMaps[res.ClientResultKey] = make(map[string]string)
	}

	zeroRemainingCargoIDs, err := s.splitCargoItems(ctx)
	if err != nil {
		return err
	}
	if err := s.splitSharedAllocations(ctx); err != nil {
		return err
	}

	// 3. 彻底删除零剩余货物项 (此时其共享箱分配已删除，外键安全)
	for _, zID := range zeroRemainingCargoIDs {
		if err := s.client.OrderCargoItem.DeleteOneID(zID).Exec(ctx); err != nil {
			return err
		}
	}
	return nil
}

func (s *seaOrderSplitExecContext) splitCargoItems(ctx context.Context) ([]uuid.UUID, error) {
	// 1. 处理货物 OrderCargoItem
	var zeroRemainingCargoIDs []uuid.UUID
	for _, res := range s.input.Results {
		targetOrderID := s.results.orderIDs[res.ClientResultKey]

		if res.ResultRole == biz.ResultRoleCreated {
			for _, ca := range res.CargoAllocations {
				if ca.PackageCount <= 0 && ca.GrossWeightKg.IsZero() && ca.VolumeCbm.IsZero() {
					continue
				}
				origCargoItem := s.locked.cargoItemsByID[ca.CargoItemID]
				if origCargoItem == nil {
					continue
				}
				fWeight, _ := ca.GrossWeightKg.Float64()
				fVol, _ := ca.VolumeCbm.Float64()

				createdItem, err := s.client.OrderCargoItem.Create().
					SetID(uuid.Must(uuid.NewV7())).
					SetOrganizationID(s.organizationID).
					SetOrderID(targetOrderID).
					SetCargoName(origCargoItem.CargoName).
					SetPackageCount(int(ca.PackageCount)).
					SetGrossWeightKg(fWeight).
					SetVolumeCbm(fVol).
					SetVersion(1).
					Save(ctx)
				if err != nil {
					return nil, err
				}
				s.results.cargoIDMaps[res.ClientResultKey][origCargoItem.ID.String()] = createdItem.ID.String()
			}
		} else {
			// 原票：逐个原始货物比对分配剩余
			caMap := make(map[uuid.UUID]*biz.SeaOrderSplitCargoAllocationInput)
			for _, ca := range res.CargoAllocations {
				caMap[ca.CargoItemID] = ca
			}
			for _, ci := range s.locked.cargoItems {
				ca := caMap[ci.ID]
				if ca != nil && (ca.PackageCount > 0 || !ca.GrossWeightKg.IsZero() || !ca.VolumeCbm.IsZero()) {
					fWeight, _ := ca.GrossWeightKg.Float64()
					fVol, _ := ca.VolumeCbm.Float64()

					if _, err := s.client.OrderCargoItem.UpdateOneID(ci.ID).
						SetPackageCount(int(ca.PackageCount)).
						SetGrossWeightKg(fWeight).
						SetVolumeCbm(fVol).
						SetVersion(ci.Version + 1).
						Save(ctx); err != nil {
						return nil, err
					}
					s.results.retainedCargoIDs[res.ClientResultKey] = append(s.results.retainedCargoIDs[res.ClientResultKey], ci.ID.String())
					s.results.cargoIDMaps[res.ClientResultKey][ci.ID.String()] = ci.ID.String()
				} else {
					zeroRemainingCargoIDs = append(zeroRemainingCargoIDs, ci.ID)
				}
			}
		}
	}
	return zeroRemainingCargoIDs, nil
}

func (s *seaOrderSplitExecContext) splitSharedAllocations(ctx context.Context) error {
	// 2. 处理共享箱分配 SeaSharedContainerAllocation
	affectedSharedContainers := make(map[uuid.UUID]struct{})
	for _, res := range s.input.Results {
		targetOrderID := s.results.orderIDs[res.ClientResultKey]
		targetHBL := s.results.houseBills[res.ClientResultKey]
		var targetHBLID uuid.UUID
		if targetHBL != nil {
			targetHBLID = targetHBL.ID
		}

		if res.ResultRole == biz.ResultRoleCreated {
			for _, sca := range res.SharedContainerAllocations {
				if sca.PackageCount <= 0 && sca.GrossWeightKg.IsZero() && sca.VolumeCbm.IsZero() {
					continue
				}
				origAlloc := s.locked.sharedAllocationsByID[sca.AllocationID]
				if origAlloc == nil {
					continue
				}
				newCargoItemIDStr, ok := s.results.cargoIDMaps[res.ClientResultKey][origAlloc.CargoItemID.String()]
				if !ok {
					return biz.MetadataError(biz.ErrSeaOrderSplitInvalidArgument, map[string]string{
						"reason":        "CARGO_ITEM_MAPPING_NOT_FOUND",
						"cargo_item_id": origAlloc.CargoItemID.String(),
					})
				}
				newCargoItemID := uuid.MustParse(newCargoItemIDStr)

				createdAlloc, err := s.client.SeaSharedContainerAllocation.Create().
					SetID(uuid.Must(uuid.NewV7())).
					SetOrganizationID(s.organizationID).
					SetSharedContainerID(origAlloc.SharedContainerID).
					SetOrderID(targetOrderID).
					SetHouseBillID(targetHBLID).
					SetCargoItemID(newCargoItemID).
					SetPackageCount(int(sca.PackageCount)).
					SetGrossWeightKg(sca.GrossWeightKg.StringFixed(3)).
					SetVolumeCbm(sca.VolumeCbm.StringFixed(6)).
					SetVersion(1).
					Save(ctx)
				if err != nil {
					return err
				}
				s.results.allocationIDMaps[res.ClientResultKey][origAlloc.ID.String()] = createdAlloc.ID.String()
				affectedSharedContainers[origAlloc.SharedContainerID] = struct{}{}
			}
		} else {
			// 原票：更新剩余或删除零剩余分配；数值未变化时跳过写入避免虚假版本递增
			scaMap := make(map[uuid.UUID]*biz.SeaOrderSplitSharedContainerAllocationInput)
			for _, sca := range res.SharedContainerAllocations {
				scaMap[sca.AllocationID] = sca
			}
			for _, origAlloc := range s.locked.sharedAllocations {
				sca := scaMap[origAlloc.ID]
				origWt, wtErr := decimal.NewFromString(origAlloc.GrossWeightKg)
				if wtErr != nil {
					return wtErr
				}
				origVol, volErr := decimal.NewFromString(origAlloc.VolumeCbm)
				if volErr != nil {
					return volErr
				}
				if sca != nil && (sca.PackageCount > 0 || !sca.GrossWeightKg.IsZero() || !sca.VolumeCbm.IsZero()) {
					if int(sca.PackageCount) != origAlloc.PackageCount || !sca.GrossWeightKg.Equal(origWt) || !sca.VolumeCbm.Equal(origVol) {
						if _, err := s.client.SeaSharedContainerAllocation.UpdateOneID(origAlloc.ID).
							SetPackageCount(int(sca.PackageCount)).
							SetGrossWeightKg(sca.GrossWeightKg.StringFixed(3)).
							SetVolumeCbm(sca.VolumeCbm.StringFixed(6)).
							SetVersion(origAlloc.Version + 1).
							Save(ctx); err != nil {
							return err
						}
						affectedSharedContainers[origAlloc.SharedContainerID] = struct{}{}
					}
					s.results.allocationIDMaps[res.ClientResultKey][origAlloc.ID.String()] = origAlloc.ID.String()
				} else {
					// 零剩余共享箱分配先删除
					if err := s.client.SeaSharedContainerAllocation.DeleteOneID(origAlloc.ID).Exec(ctx); err != nil {
						return err
					}
					affectedSharedContainers[origAlloc.SharedContainerID] = struct{}{}
				}
			}
		}
	}

	// 2.1 共享箱聚合版本闭环：Allocation 发生创建、变更或删除后，
	// 每个受影响 SharedContainer 在同一事务内恰好递增一次版本，按已排序 ID 固定顺序写入。
	for _, scID := range s.locked.sharedContainerIDs {
		if _, affected := affectedSharedContainers[scID]; !affected {
			continue
		}
		lockedSC := s.locked.sharedContainers[scID]
		if _, err := s.client.SeaSharedContainer.UpdateOneID(scID).
			SetVersion(lockedSC.Version + 1).
			Save(ctx); err != nil {
			return err
		}
	}
	return nil
}
