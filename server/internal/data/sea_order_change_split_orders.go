package data

import (
	"context"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	orderent "github.com/roncin/roncin-go-admin/server/internal/data/ent/order"
	ordercommissionattributionent "github.com/roncin/roncin-go-admin/server/internal/data/ent/ordercommissionattribution"
	orderlifecycleeventent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderlifecycleevent"
	orderpersonnelent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderpersonnel"
)

func (s *seaOrderSplitExecContext) writeResultOrders(ctx context.Context) error {
	if err := s.prepareTargets(ctx); err != nil {
		return err
	}

	s.results.orderIDs = make(map[string]uuid.UUID)
	s.results.orderNos = make(map[string]string)
	s.results.finalMasterBillIDs = make(map[string]uuid.UUID)
	s.reassignmentEventIDs = make([]uuid.UUID, 0)

	for _, res := range s.input.Results {
		target := s.targetInputs[res.ClientTargetKey]
		if target == nil {
			return biz.ErrSeaOrderSplitInvalidArgument
		}
		now := time.Now().UTC()

		if res.ResultRole == biz.ResultRoleOriginal {
			if err := s.applyOriginalOrderTarget(ctx, res, target, now); err != nil {
				return err
			}
		} else {
			newOrder, err := s.createChildOrder(ctx, res, target)
			if err != nil {
				return err
			}
			if err := s.copyChildOrderDetails(ctx, newOrder); err != nil {
				return err
			}
			if err := s.linkChildOrder(ctx, res, target, newOrder, now); err != nil {
				return err
			}
		}
	}
	return nil
}

func (s *seaOrderSplitExecContext) createChildOrder(ctx context.Context, res *biz.SeaOrderSplitResultInput, target *biz.SeaOrderSplitTargetInput) (*ent.Order, error) {
	// 新建子操作票
	orderNo := s.createdOrderNumbers[res.ClientResultKey]
	// 拆票幂等由拆票事件键承担；子单幂等键列为 NOT NULL，
	// 由服务端生成随机键填充（每个子单独立生成，避免同批
	// 子单撞 (organization_id, idempotency_key) 唯一索引）。
	createOrder := s.client.Order.Create().
		SetOrganizationID(s.organizationID).
		SetOrderNo(orderNo).
		SetIdempotencyKey(uuid.NewString()).
		SetBusinessType(s.sourceOrder.BusinessType).
		SetTradeDirection(s.sourceOrder.TradeDirection).
		SetNillableTradeTerm(s.sourceOrder.TradeTerm).
		SetPaymentTerm(s.sourceOrder.PaymentTerm).
		SetNillableShipmentType(s.sourceOrder.ShipmentType).
		SetNillableContainerOwnership(s.sourceOrder.ContainerOwnership).
		SetCustomerID(s.sourceOrder.CustomerID).
		SetCustomerReferenceNo(s.sourceOrder.CustomerReferenceNo).
		SetShipperShortName(s.sourceOrder.ShipperShortName).
		SetConsigneeShortName(s.sourceOrder.ConsigneeShortName).
		SetNillableBookingAgentID(s.sourceOrder.BookingAgentID).
		SetNillableForeignAgentID(s.sourceOrder.ForeignAgentID).
		SetNillableShippingAgentID(s.sourceOrder.ShippingAgentID).
		SetNillableDestinationLocationID(s.sourceOrder.DestinationLocationID).
		SetOrderDate(s.sourceOrder.OrderDate).
		SetNotes(s.sourceOrder.Notes).
		SetBookingNotes(s.sourceOrder.BookingNotes).
		SetOperationNotes(s.sourceOrder.OperationNotes).
		SetFlowStatus(s.sourceOrder.FlowStatus).
		SetTerminationStatus(orderent.TerminationStatusACTIVE).
		SetClosureStatus(orderent.ClosureStatusOPEN).
		SetVersion(1)

	if target.TargetType != biz.SplitTargetTypeCurrent {
		tEntity := s.targetEntities[target.ClientTargetKey]
		if tEntity == nil {
			return nil, biz.ErrSeaOrderSplitInvalidArgument
		}
		targetTE := tEntity.TE
		createOrder.SetVesselVoyage(biz.CombineVesselVoyage(targetTE.VesselName, targetTE.VoyageNo))
		createOrder.SetShippingLineID(targetTE.ShippingLineID)
		createOrder.SetNillableOriginLocationID(targetTE.OriginLocationID)
		createOrder.SetNillableDischargeLocationID(targetTE.DischargeLocationID)
		createOrder.SetNillableTransitLocationID(targetTE.TransitLocationID)
		if targetTE.Etd != nil {
			createOrder.SetEtd(targetTE.Etd.Format(time.RFC3339))
		}
		if targetTE.Eta != nil {
			createOrder.SetEta(targetTE.Eta.Format(time.RFC3339))
		}
	} else {
		createOrder.SetVesselVoyage(s.sourceOrder.VesselVoyage)
		createOrder.SetNillableShippingLineID(s.sourceOrder.ShippingLineID)
		createOrder.SetNillableOriginLocationID(s.sourceOrder.OriginLocationID)
		createOrder.SetNillableDischargeLocationID(s.sourceOrder.DischargeLocationID)
		createOrder.SetNillableTransitLocationID(s.sourceOrder.TransitLocationID)
		createOrder.SetEtd(s.sourceOrder.Etd)
		createOrder.SetEta(s.sourceOrder.Eta)
	}

	if res.InternalReferenceNo != nil && strings.TrimSpace(*res.InternalReferenceNo) != "" {
		createOrder.SetInternalReferenceNo(strings.TrimSpace(*res.InternalReferenceNo))
	} else {
		createOrder.SetInternalReferenceNo("")
	}
	if res.BookingNotes != nil {
		createOrder.SetBookingNotes(*res.BookingNotes)
	}
	if res.AllocationNotes != nil {
		createOrder.SetAllocationNotes(*res.AllocationNotes)
	} else if target == nil || target.TargetType == biz.SplitTargetTypeCurrent {
		createOrder.SetAllocationNotes(s.sourceOrder.AllocationNotes)
	} else {
		createOrder.SetAllocationNotes("")
	}
	if res.OperationNotes != nil {
		createOrder.SetOperationNotes(*res.OperationNotes)
	}

	newOrder, err := createOrder.Save(ctx)
	if err != nil {
		return nil, mapEntConstraint(err, "order_organization_id_order_no", biz.ErrOrderNumberExists)
	}

	s.results.orderIDs[res.ClientResultKey] = newOrder.ID
	s.results.orderNos[res.ClientResultKey] = newOrder.OrderNo
	return newOrder, nil
}

func (s *seaOrderSplitExecContext) copyChildOrderDetails(ctx context.Context, newOrder *ent.Order) error {
	// 复制人员
	sourcePersonnel, err := s.client.OrderPersonnel.Query().
		Where(orderpersonnelent.OrderIDEQ(s.sourceOrder.ID)).
		All(ctx)
	if err != nil {
		return err
	}
	pList := make([]*biz.OrderPersonnel, 0, len(sourcePersonnel))
	for _, sp := range sourcePersonnel {
		pList = append(pList, &biz.OrderPersonnel{
			UserID:         sp.UserID,
			OrganizationID: sp.OrganizationID,
			Role:           biz.OrderPersonnelRole(sp.Role),
		})
	}
	if err := createOrderPersonnel(ctx, s.tx, s.organizationID, newOrder.ID, newOrder.OrderNo, pList); err != nil {
		return err
	}

	// 复制提成归属快照
	sourceAttributions, err := s.client.OrderCommissionAttribution.Query().
		Where(ordercommissionattributionent.OrderIDEQ(s.sourceOrder.ID)).
		All(ctx)
	if err != nil {
		return err
	}
	attrBuilders := make([]*ent.OrderCommissionAttributionCreate, 0, len(sourceAttributions))
	for _, sa := range sourceAttributions {
		attrBuilders = append(attrBuilders, s.client.OrderCommissionAttribution.Create().
			SetID(uuid.Must(uuid.NewV7())).
			SetOrganizationID(s.organizationID).
			SetOrderID(newOrder.ID).
			SetCustomerID(sa.CustomerID).
			SetSourceAssignmentID(sa.SourceAssignmentID).
			SetEmployeeID(sa.EmployeeID).
			SetEmployeeName(sa.EmployeeName).
			SetPersonnelRole(sa.PersonnelRole).
			SetAttributedAt(sa.AttributedAt),
		)
	}
	if len(attrBuilders) > 0 {
		if _, err := s.client.OrderCommissionAttribution.CreateBulk(attrBuilders...).Save(ctx); err != nil {
			return err
		}
	}

	// 复制品类
	cargoCategories, err := s.sourceOrder.QueryCargoCategories().All(ctx)
	if err != nil {
		return err
	}
	cIDs := make([]uuid.UUID, 0, len(cargoCategories))
	for _, c := range cargoCategories {
		cIDs = append(cIDs, c.MasterDataItemID)
	}
	if err := replaceOrderSelections(ctx, s.tx, newOrder.ID, cIDs); err != nil {
		return err
	}

	// 写入来源生命周期事件
	if _, err := s.client.OrderLifecycleEvent.Create().
		SetOrderID(newOrder.ID).
		SetDimension(orderlifecycleeventent.DimensionORIGIN).
		SetToStatus(string(s.sourceOrder.FlowStatus)).
		SetAction("CREATED_BY_SPLIT").
		SetReferenceType("SEA_ORDER_SPLIT_EVENT").
		SetReferenceID(s.splitEventID).
		SetOperatorID(s.actorID).
		Save(ctx); err != nil {
		return err
	}
	return nil
}

func (s *seaOrderSplitExecContext) updateOrderVoyage(ctx context.Context, orderID uuid.UUID, targetTE *ent.SeaTransportExecution) (*ent.Order, error) {
	orderUpdate := s.client.Order.UpdateOneID(orderID).
		SetVesselVoyage(biz.CombineVesselVoyage(targetTE.VesselName, targetTE.VoyageNo))
	orderUpdate.SetShippingLineID(targetTE.ShippingLineID)
	if targetTE.OriginLocationID != nil {
		orderUpdate.SetOriginLocationID(*targetTE.OriginLocationID)
	} else {
		orderUpdate.ClearOriginLocationID()
	}
	if targetTE.DischargeLocationID != nil {
		orderUpdate.SetDischargeLocationID(*targetTE.DischargeLocationID)
	} else {
		orderUpdate.ClearDischargeLocationID()
	}
	if targetTE.TransitLocationID != nil {
		orderUpdate.SetTransitLocationID(*targetTE.TransitLocationID)
	} else {
		orderUpdate.ClearTransitLocationID()
	}
	if targetTE.Etd != nil {
		orderUpdate.SetEtd(targetTE.Etd.Format(time.RFC3339))
	} else {
		orderUpdate.ClearEtd()
	}
	if targetTE.Eta != nil {
		orderUpdate.SetEta(targetTE.Eta.Format(time.RFC3339))
	} else {
		orderUpdate.ClearEta()
	}
	return orderUpdate.Save(ctx)
}

func (s *seaOrderSplitExecContext) finishSourceOrder(ctx context.Context) error {
	sourceUpdate := s.client.Order.UpdateOneID(s.sourceOrder.ID).SetVersion(s.sourceOrder.Version + 1)
	if s.movesFees {
		sourceUpdate.AddFeeContentVersion(1)
	}
	if _, err := sourceUpdate.Save(ctx); err != nil {
		return err
	}

	if _, err := s.client.OrderLifecycleEvent.Create().
		SetOrderID(s.sourceOrder.ID).
		SetDimension(orderlifecycleeventent.DimensionFLOW).
		SetToStatus(string(s.sourceOrder.FlowStatus)).
		SetAction("SPLIT_SOURCE").
		SetReferenceType("SEA_ORDER_SPLIT_EVENT").
		SetReferenceID(s.splitEventID).
		SetOperatorID(s.actorID).
		Save(ctx); err != nil {
		return err
	}
	return nil
}
