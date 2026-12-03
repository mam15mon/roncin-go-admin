package data

import (
	"context"

	"github.com/google/uuid"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	orderent "github.com/roncin/roncin-go-admin/server/internal/data/ent/order"
	ordercontainerrequestent "github.com/roncin/roncin-go-admin/server/internal/data/ent/ordercontainerrequest"
)

func (s *seaOrderSplitExecContext) validateContainerAssignments() error {
	// 2. 真实独占箱分配校验：每只箱恰好分配到 1 个结果
	s.containerToResultKey = make(map[uuid.UUID]string)
	for _, res := range s.input.Results {
		for _, cID := range res.ContainerIDs {
			if _, exists := s.locked.containersByID[cID]; !exists {
				return biz.MetadataError(biz.ErrSeaOrderSplitInvalidArgument, map[string]string{
					"reason":            "CONTAINER_NOT_FOUND",
					"container_id":      cID.String(),
					"client_result_key": res.ClientResultKey,
				})
			}
			if prevKey, seen := s.containerToResultKey[cID]; seen {
				return biz.MetadataError(biz.ErrSeaOrderSplitEntityCrossesResults, map[string]string{
					"reason":        "CONTAINER_CROSSES_RESULTS",
					"container_id":  cID.String(),
					"first_result":  prevKey,
					"second_result": res.ClientResultKey,
				})
			}
			s.containerToResultKey[cID] = res.ClientResultKey
		}
	}
	if len(s.containerToResultKey) != len(s.locked.containers) {
		return biz.MetadataError(biz.ErrSeaOrderSplitInvalidArgument, map[string]string{
			"reason":  "CONTAINER_ALLOCATION_INCOMPLETE",
			"message": "所有集装箱必须分配且只能属于一个结果",
		})
	}
	return nil
}

func (s *seaOrderSplitExecContext) moveContainers(ctx context.Context) error {
	for cID, rKey := range s.containerToResultKey {
		targetOrderID := s.results.orderIDs[rKey]
		lockedContainer := s.locked.containersByID[cID]
		if lockedContainer != nil && lockedContainer.OrderID != targetOrderID {
			if _, err := s.client.OrderContainer.UpdateOneID(cID).
				SetOrderID(targetOrderID).
				SetVersion(lockedContainer.Version + 1).
				Save(ctx); err != nil {
				return err
			}
		}
	}
	return nil
}

func (s *seaOrderSplitExecContext) rebuildContainerPlans(ctx context.Context) error {
	// A.5: FCL 箱计划：新票=各规格实际箱数；原票=原计划减全部拆出实际箱后的未落实余量 + 原票实际箱；LCL/散杂不得生成计划
	s.results.containerPlans = make(map[string][]map[string]interface{})
	for _, res := range s.input.Results {
		s.results.containerPlans[res.ClientResultKey] = make([]map[string]interface{}, 0)
	}

	if s.sourceOrder.ShipmentType != nil && *s.sourceOrder.ShipmentType == orderent.ShipmentTypeFCL {
		origPlanBySpec := make(map[uuid.UUID]int)
		for _, bp := range s.beforeContainerPlans {
			origPlanBySpec[bp.ContainerSpecID] = bp.Quantity
		}

		// 删除原票现有箱计划
		if _, err := s.client.OrderContainerRequest.Delete().
			Where(ordercontainerrequestent.OrderIDEQ(s.sourceOrder.ID)).
			Exec(ctx); err != nil {
			return err
		}

		actualBySpecByResult := make(map[string]map[uuid.UUID]int)
		totalSplitOutBySpec := make(map[uuid.UUID]int)
		retainedActualBySpec := make(map[uuid.UUID]int)
		for _, res := range s.input.Results {
			actualBySpecByResult[res.ClientResultKey] = make(map[uuid.UUID]int)
		}
		for cID, rKey := range s.containerToResultKey {
			c := s.locked.containersByID[cID]
			if c != nil && c.ContainerSpecID != uuid.Nil {
				actualBySpecByResult[rKey][c.ContainerSpecID]++
				if rKey != s.originalResultKey {
					totalSplitOutBySpec[c.ContainerSpecID]++
				} else {
					retainedActualBySpec[c.ContainerSpecID]++
				}
			}
		}

		allSpecs := make(map[uuid.UUID]bool)
		for specID := range origPlanBySpec {
			allSpecs[specID] = true
		}
		for _, specMap := range actualBySpecByResult {
			for specID := range specMap {
				allSpecs[specID] = true
			}
		}

		// 原票箱计划: 原计划减全部拆出实际箱后的未落实余量 + 原票实际箱
		for specID := range allSpecs {
			origPlan := origPlanBySpec[specID]
			splitOut := totalSplitOutBySpec[specID]
			retained := retainedActualBySpec[specID]
			planQty := (origPlan - splitOut)
			if planQty < retained {
				planQty = retained
			}
			if planQty > 0 {
				if _, err := s.client.OrderContainerRequest.Create().
					SetOrderID(s.sourceOrder.ID).
					SetContainerSpecID(specID).
					SetQuantity(planQty).
					Save(ctx); err != nil {
					return err
				}
				s.results.containerPlans[s.originalResultKey] = append(s.results.containerPlans[s.originalResultKey], map[string]interface{}{
					"container_spec_id": specID,
					"quantity":          planQty,
				})
			}
		}

		// 新票箱计划: 各规格实际箱数
		for _, res := range s.input.Results {
			if res.ResultRole == biz.ResultRoleCreated {
				childOrderID := s.results.orderIDs[res.ClientResultKey]
				for specID, actualCount := range actualBySpecByResult[res.ClientResultKey] {
					if actualCount > 0 {
						if _, err := s.client.OrderContainerRequest.Create().
							SetOrderID(childOrderID).
							SetContainerSpecID(specID).
							SetQuantity(actualCount).
							Save(ctx); err != nil {
							return err
						}
						s.results.containerPlans[res.ClientResultKey] = append(s.results.containerPlans[res.ClientResultKey], map[string]interface{}{
							"container_spec_id": specID,
							"quantity":          actualCount,
						})
					}
				}
			}
		}
	} else {
		// LCL / 散杂等不得生成计划，清理原票已存在的箱计划
		if _, err := s.client.OrderContainerRequest.Delete().
			Where(ordercontainerrequestent.OrderIDEQ(s.sourceOrder.ID)).
			Exec(ctx); err != nil {
			return err
		}
	}
	return nil
}
