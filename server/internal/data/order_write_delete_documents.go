package data

import (
	"context"

	"github.com/google/uuid"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	airhouse "github.com/roncin/roncin-go-admin/server/internal/data/ent/airhousewaybill"
	airversion "github.com/roncin/roncin-go-admin/server/internal/data/ent/airhousewaybillversion"
	airhistory "github.com/roncin/roncin-go-admin/server/internal/data/ent/airmasterwaybillhistory"
	airlink "github.com/roncin/roncin-go-admin/server/internal/data/ent/airmasterwaybillorderlink"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/airweightconfirmation"
	houseent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seahousebill"
	houseversion "github.com/roncin/roncin-go-admin/server/internal/data/ent/seahousebillversion"
	masterent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seamasterbill"
	sealink "github.com/roncin/roncin-go-admin/server/internal/data/ent/seamasterbillorderlink"
	masterversion "github.com/roncin/roncin-go-admin/server/internal/data/ent/seamasterbillversion"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/seaorderreassignmentevent"
	transportent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seatransportexecution"
)

func findSeaDraftDeleteLink(ctx context.Context, tx *ent.Tx, org, id uuid.UUID) (*ent.SeaMasterBillOrderLink, error) {
	link, err := tx.SeaMasterBillOrderLink.Query().
		Where(sealink.OrganizationIDEQ(org), sealink.OrderIDEQ(id), sealink.StatusEQ(sealink.StatusACTIVE)).
		Only(ctx)
	if ent.IsNotFound(err) {
		return nil, nil
	}
	return link, err
}

func deleteSeaDraftDocuments(ctx context.Context, tx *ent.Tx, order *ent.Order, preRead *ent.SeaMasterBillOrderLink) (string, string, error) {
	link, err := findSeaDraftDeleteLink(ctx, tx, order.OrganizationID, order.ID)
	if err != nil {
		return "", "", err
	}
	// 已持有 Order 锁，先重验无锁预读，避免用旧关联选取母单及航次。
	if (link == nil) != (preRead == nil) || link != nil &&
		(link.ID != preRead.ID || link.MasterBillID != preRead.MasterBillID || link.TransportExecutionID != preRead.TransportExecutionID) {
		return "", "", biz.ErrOrderDeleteConflict
	}
	historicalLink, err := tx.SeaMasterBillOrderLink.Query().
		Where(sealink.OrderIDEQ(order.ID), sealink.StatusNEQ(sealink.StatusACTIVE)).Exist(ctx)
	if err != nil {
		return "", "", err
	}
	if historicalLink {
		return "", "", biz.NewOrderDeleteBlocked("订单已有海运母单关联历史，不能删除")
	}
	if link == nil {
		hasHouse, err := tx.SeaHouseBill.Query().Where(houseent.OrderIDEQ(order.ID)).Exist(ctx)
		if hasHouse {
			return "", "", biz.NewOrderDeleteBlocked("订单分单缺少有效的海运母单关联，不能删除")
		}
		return "", "", err
	}

	master, err := tx.SeaMasterBill.Query().Where(masterent.IDEQ(link.MasterBillID), masterent.OrganizationIDEQ(order.OrganizationID),
		masterent.BusinessTypeEQ(string(order.BusinessType))).ForUpdate().Only(ctx)
	if err != nil {
		return "", "", err
	}
	transport, err := tx.SeaTransportExecution.Query().Where(transportent.IDEQ(link.TransportExecutionID),
		transportent.OrganizationIDEQ(order.OrganizationID)).ForUpdate().Only(ctx)
	if err != nil {
		return "", "", err
	}
	if _, err := tx.SeaMasterBillOrderLink.Query().Where(sealink.IDEQ(link.ID)).ForUpdate().Only(ctx); err != nil {
		return "", "", err
	}
	houses, err := tx.SeaHouseBill.Query().Where(houseent.OrderIDEQ(order.ID)).Order(houseent.ByID()).ForUpdate().All(ctx)
	if err != nil {
		return "", "", err
	}
	var houseNo string
	for _, house := range houses {
		if house.MasterBillID != master.ID || house.OrganizationID != order.OrganizationID {
			return "", "", biz.NewOrderDeleteBlocked("订单分单与当前海运母单关联不一致，不能删除")
		}
		if err := deleteSeaDraftHouse(ctx, tx, house); err != nil {
			return "", "", err
		}
		if house.Status != houseent.StatusVOIDED {
			houseNo = house.HouseNo
		}
	}
	if err := tx.SeaMasterBillOrderLink.DeleteOneID(link.ID).Exec(ctx); err != nil {
		return "", "", err
	}
	if err := deleteOrphanedSeaDraftMaster(ctx, tx, master); err != nil {
		return "", "", err
	}
	if err := deleteOrphanedSeaDraftTransport(ctx, tx, transport.ID); err != nil {
		return "", "", err
	}
	return master.MasterNo, houseNo, nil
}

func deleteSeaDraftHouse(ctx context.Context, tx *ent.Tx, house *ent.SeaHouseBill) error {
	referenced, err := tx.SeaHouseBill.Query().Where(houseent.IDEQ(house.ID), houseent.Or(
		houseent.HasSharedContainerAllocations(), houseent.HasLockSnapshots(), houseent.HasVoidEvents(),
		houseent.HasPreviousModeChangeEvents(), houseent.HasTargetModeChangeEvents(), houseent.HasReleasePods(),
		houseent.HasVersionsWith(houseversion.Or(houseversion.HasLockSnapshots(), houseversion.HasVoidEvents(),
			houseversion.HasPreviousVoidEvents(), houseversion.HasPreviousModeChangeEvents(), houseversion.HasTargetModeChangeEvents())),
	)).Exist(ctx)
	if err != nil {
		return err
	}
	if referenced {
		return biz.NewOrderDeleteBlocked("订单海运分单或分单版本已被下游业务引用，不能删除")
	}
	if house.CurrentVersionID != nil {
		if err := house.Update().ClearCurrentVersionID().Exec(ctx); err != nil {
			return err
		}
	}
	if _, err := tx.SeaHouseBillVersion.Delete().Where(houseversion.HouseBillIDEQ(house.ID)).Exec(ctx); err != nil {
		return err
	}
	// 可变正文和版本正文均为 Ent 内嵌列，随所属单证行一起清理。
	return tx.SeaHouseBill.DeleteOneID(house.ID).Exec(ctx)
}

func deleteOrphanedSeaDraftMaster(ctx context.Context, tx *ent.Tx, master *ent.SeaMasterBill) error {
	referenced, err := tx.SeaMasterBill.Query().Where(masterent.IDEQ(master.ID), masterent.Or(
		masterent.HasOrderLinks(), masterent.HasHouseBills(), masterent.HasHouseBillVersions(),
		masterent.HasInitialSeaOrderSplitResults(), masterent.HasFinalSeaOrderSplitResults(),
		masterent.HasPreviousSeaOrderReassignments(), masterent.HasTargetSeaOrderReassignments(),
		masterent.HasLockRecords(), masterent.HasVoidEvents(), masterent.HasReleasePods(),
		masterent.HasVersionsWith(masterversion.Or(masterversion.HasLockRecords(), masterversion.HasVoidEvents(), masterversion.HasPreviousVoidEvents())),
	)).Exist(ctx)
	if err != nil || referenced {
		return err
	}
	if master.CurrentVersionID != nil {
		if err := master.Update().ClearCurrentVersionID().Exec(ctx); err != nil {
			return err
		}
	}
	if _, err := tx.SeaMasterBillVersion.Delete().Where(masterversion.MasterBillIDEQ(master.ID)).Exec(ctx); err != nil {
		return err
	}
	return tx.SeaMasterBill.DeleteOneID(master.ID).Exec(ctx)
}

func deleteOrphanedSeaDraftTransport(ctx context.Context, tx *ent.Tx, id uuid.UUID) error {
	referenced, err := tx.SeaTransportExecution.Query().Where(transportent.IDEQ(id), transportent.Or(
		transportent.HasOrderLinks(), transportent.HasSharedContainers(), transportent.HasLockRecords(), transportent.HasVersions(),
	)).Exist(ctx)
	if err != nil || referenced {
		return err
	}
	// 改配事件的航次 ID 为快照引用，没有外键约束。
	referenced, err = tx.SeaOrderReassignmentEvent.Query().Where(seaorderreassignmentevent.Or(
		seaorderreassignmentevent.PreviousTransportExecutionIDEQ(id), seaorderreassignmentevent.TargetTransportExecutionIDEQ(id),
	)).Exist(ctx)
	if err != nil || referenced {
		return err
	}
	return tx.SeaTransportExecution.DeleteOneID(id).Exec(ctx)
}

func deleteAirDraftDocuments(ctx context.Context, tx *ent.Tx, order *ent.Order, locked *airMasterLockContext) (string, string, error) {
	// 航空辅助方法已锁定成员 Order、主单及活动 Link；再锁本票 HAWB。
	house, err := tx.AirHouseWaybill.Query().Where(airhouse.OrderIDEQ(order.ID)).ForUpdate().Only(ctx)
	if err != nil && !ent.IsNotFound(err) {
		return "", "", err
	}
	if house != nil && house.Status == "RELEASED" {
		return "", "", biz.NewOrderDeleteBlocked("订单空运分单已签发，不能删除")
	}
	historicalLink, err := tx.AirMasterWaybillOrderLink.Query().
		Where(airlink.OrderIDEQ(order.ID), airlink.StatusNEQ("ACTIVE")).Exist(ctx)
	if err != nil {
		return "", "", err
	}
	if historicalLink {
		return "", "", biz.NewOrderDeleteBlocked("订单已有空运主单关联历史，不能删除")
	}
	if locked == nil {
		if house != nil {
			return "", "", biz.ErrOrderDeleteConflict
		}
		// 无关联路径同样在订单锁内重验，防止预读后并发绑定主单。
		exists, err := tx.AirMasterWaybillOrderLink.Query().Where(airlink.OrderIDEQ(order.ID)).Exist(ctx)
		if exists {
			return "", "", biz.ErrOrderDeleteConflict
		}
		return "", "", err
	}

	var houseNo string
	if house != nil {
		houseNo = house.HouseNo
		if _, err := tx.AirHouseWaybillVersion.Delete().Where(airversion.HouseWaybillIDEQ(house.ID)).Exec(ctx); err != nil {
			return "", "", err
		}
		if err := tx.AirHouseWaybill.DeleteOneID(house.ID).Exec(ctx); err != nil {
			return "", "", err
		}
	}
	for _, link := range locked.links {
		if link.OrderID == order.ID {
			if err := tx.AirMasterWaybillOrderLink.DeleteOneID(link.ID).Exec(ctx); err != nil {
				return "", "", err
			}
			break
		}
	}
	if err := deleteOrphanedAirDraftMaster(ctx, tx, locked.master.ID); err != nil {
		return "", "", err
	}
	return locked.master.MasterNo, houseNo, nil
}

func deleteOrphanedAirDraftMaster(ctx context.Context, tx *ent.Tx, id uuid.UUID) error {
	referenced, err := tx.AirMasterWaybillOrderLink.Query().Where(airlink.MasterWaybillIDEQ(id)).Exist(ctx)
	if err != nil || referenced {
		return err
	}
	referenced, err = tx.AirHouseWaybill.Query().Where(airhouse.MasterWaybillIDEQ(id)).Exist(ctx)
	if err != nil || referenced {
		return err
	}
	referenced, err = tx.AirWeightConfirmation.Query().Where(airweightconfirmation.TargetIDEQ(id),
		airweightconfirmation.ScopeEQ(airweightconfirmation.ScopeMASTER)).Exist(ctx)
	if err != nil || referenced {
		return err
	}
	if _, err := tx.AirMasterWaybillHistory.Delete().Where(airhistory.MasterWaybillIDEQ(id)).Exec(ctx); err != nil {
		return err
	}
	return tx.AirMasterWaybill.DeleteOneID(id).Exec(ctx)
}
