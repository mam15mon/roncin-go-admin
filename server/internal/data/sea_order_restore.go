package data

import (
	"context"
	"time"

	"github.com/go-kratos/kratos/v3/errors"
	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	orderent "github.com/roncin/roncin-go-admin/server/internal/data/ent/order"
	houseent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seahousebill"
	masterent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seamasterbill"
	linkent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seamasterbillorderlink"
	transportent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seatransportexecution"
)

func seaRestoreConflict(message string) error {
	return errors.Conflict("SEA_DOCUMENT_STRUCTURE_CONFLICT", message)
}

// lockSeaOrderRestore 先排序锁定完整成员订单，再锁主单、关系、航程及分单；不在取得主单锁后补锁成员。
func lockSeaOrderRestore(ctx context.Context, tx *ent.Tx, org, orderID uuid.UUID, located *ent.SeaMasterBillOrderLink) (*ent.Order, *ent.SeaMasterBillOrderLink, error) {
	memberLinks, err := tx.SeaMasterBillOrderLink.Query().Where(linkent.MasterBillIDEQ(located.MasterBillID), linkent.StatusEQ(linkent.StatusACTIVE)).All(ctx)
	if err != nil {
		return nil, nil, err
	}
	if err := validateSeaMasterMemberIdentities(ctx, tx.Client(), org, located.MasterBillID, memberLinks); err != nil {
		return nil, nil, err
	}
	memberIDs := make([]uuid.UUID, 0, len(memberLinks)+1)
	memberIDs = append(memberIDs, orderID)
	for _, link := range memberLinks {
		memberIDs = append(memberIDs, link.OrderID)
	}
	memberIDs = sortAndDeduplicateUUIDs(memberIDs)
	orders, err := tx.Order.Query().Where(orderent.OrganizationIDEQ(org), orderent.IDIn(memberIDs...)).Order(orderent.ByID()).ForUpdate().All(ctx)
	if err != nil {
		return nil, nil, err
	}
	if len(orders) != len(memberIDs) {
		return nil, nil, biz.ErrSeaDocumentStructureConflict
	}
	var target *ent.Order
	for _, order := range orders {
		if order.ID == orderID {
			target = order
		}
		if !biz.OrderBusinessType(order.BusinessType).IsSea() {
			return nil, nil, biz.ErrSeaDocumentStructureConflict
		}
		if order.LockedAt != nil {
			return nil, nil, seaRestoreConflict("原主单关联订单已锁定，请先解锁后恢复")
		}
		if order.ID != orderID && order.TerminationStatus != orderent.TerminationStatusACTIVE {
			return nil, nil, seaRestoreConflict("原主单存在不可加入的成员状态，请先处理后恢复")
		}
	}
	if target == nil {
		return nil, nil, biz.ErrOrderNotFound
	}
	master, err := tx.SeaMasterBill.Query().Where(masterent.IDEQ(located.MasterBillID), masterent.OrganizationIDEQ(org), masterent.BusinessTypeEQ(string(target.BusinessType))).ForUpdate().Only(ctx)
	if err != nil {
		return nil, nil, mapEntError(err, biz.ErrSeaMasterBillNotFound, nil)
	}
	if master.Status == masterent.StatusVOIDED {
		return nil, nil, biz.ErrSeaDocumentVoided
	}
	links, err := tx.SeaMasterBillOrderLink.Query().Where(linkent.Or(linkent.IDEQ(located.ID), linkent.And(linkent.MasterBillIDEQ(master.ID), linkent.StatusEQ(linkent.StatusACTIVE)))).Order(linkent.ByID()).ForUpdate().All(ctx)
	if err != nil {
		return nil, nil, err
	}
	var source *ent.SeaMasterBillOrderLink
	actualMembers := []uuid.UUID{orderID}
	for _, link := range links {
		if link.ID == located.ID {
			source = link
		}
		if link.Status == linkent.StatusACTIVE {
			actualMembers = append(actualMembers, link.OrderID)
		}
	}
	if err := validateSeaMasterMemberIdentities(ctx, tx.Client(), org, master.ID, links); err != nil {
		return nil, nil, err
	}
	if !equalUUIDSlices(sortAndDeduplicateUUIDs(actualMembers), memberIDs) {
		return nil, nil, biz.ErrSeaDocumentStructureConflict
	}
	if source == nil || source.OrganizationID != org || source.OrderID != orderID || source.Status != linkent.StatusENDED || source.MasterBillID != located.MasterBillID || source.TransportExecutionID != located.TransportExecutionID || source.DocumentStructure != located.DocumentStructure || source.Version != located.Version || source.EndedAt == nil || located.EndedAt == nil || !source.EndedAt.Equal(*located.EndedAt) || source.EndedReason == nil || *source.EndedReason != orderTerminationLinkEndedReason {
		return nil, nil, biz.ErrSeaDocumentStructureConflict
	}
	active, err := tx.SeaMasterBillOrderLink.Query().Where(linkent.OrganizationIDEQ(org), linkent.OrderIDEQ(orderID), linkent.StatusEQ(linkent.StatusACTIVE)).Exist(ctx)
	if err != nil {
		return nil, nil, err
	}
	if active {
		return nil, nil, biz.ErrOrderStatusConflict
	}
	for _, link := range links {
		if link.Status != linkent.StatusACTIVE {
			continue
		}
		if source.DocumentStructure != linkent.DocumentStructureHOUSE || link.DocumentStructure != linkent.DocumentStructureHOUSE {
			return nil, nil, seaRestoreConflict("原主单当前不满足直单独占或全员分单约束，不能恢复")
		}
	}
	transport, err := tx.SeaTransportExecution.Query().Where(transportent.IDEQ(source.TransportExecutionID), transportent.OrganizationIDEQ(org)).ForUpdate().Only(ctx)
	if err != nil {
		return nil, nil, mapEntError(err, biz.ErrSeaMasterBillNotFound, nil)
	}
	if transport.ShippingLineID != master.ShippingLineID || seaTransportExecutionDiffersFromOrder(transport, &biz.Order{ShippingLineID: target.ShippingLineID, OriginLocationID: target.OriginLocationID, DischargeLocationID: target.DischargeLocationID, TransitLocationID: target.TransitLocationID, VesselVoyage: target.VesselVoyage, ETD: target.Etd, ETA: target.Eta}) {
		return nil, nil, seaRestoreConflict("原主单或原航程资料与订单不一致，不能直接恢复，请核对运输安排")
	}
	houses, err := tx.SeaHouseBill.Query().Where(houseent.OrganizationIDEQ(org), houseent.OrderIDEQ(orderID), houseent.StatusNEQ(houseent.StatusVOIDED)).Order(houseent.ByID()).ForUpdate().All(ctx)
	if err != nil {
		return nil, nil, err
	}
	switch source.DocumentStructure {
	case linkent.DocumentStructureDIRECT:
		if len(houses) != 0 {
			return nil, nil, biz.ErrSeaDocumentStructureConflict
		}
	case linkent.DocumentStructureHOUSE:
		if len(houses) != 1 || houses[0].MasterBillID != master.ID {
			return nil, nil, seaRestoreConflict("原分单已作废或结构已变化，不能恢复")
		}
	default:
		return nil, nil, biz.ErrSeaDocumentStructureInvalid
	}
	return target, source, nil
}

func createSeaOrderRestoreLink(ctx context.Context, tx *ent.Tx, source *ent.SeaMasterBillOrderLink, at time.Time) (*ent.SeaMasterBillOrderLink, error) {
	link, err := tx.SeaMasterBillOrderLink.Create().SetOrganizationID(source.OrganizationID).SetOrderID(source.OrderID).SetMasterBillID(source.MasterBillID).SetTransportExecutionID(source.TransportExecutionID).SetDocumentStructure(source.DocumentStructure).SetStatus(linkent.StatusACTIVE).SetStartedAt(at).SetVersion(1).Save(ctx)
	return link, mapEntError(err, nil, biz.ErrSeaDocumentStructureConflict)
}
