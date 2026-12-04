package data

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/google/uuid"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/airweightconfirmation"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/financebillline"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/financecommissionapplicationline"
	orderent "github.com/roncin/roncin-go-admin/server/internal/data/ent/order"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/orderabnormalcase"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/orderattachment"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/ordercargocategory"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/ordercargoitem"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/ordercommissionattribution"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/ordercontainer"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/ordercontainerrequest"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfee"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfeecorrectionrequest"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfeereviewevent"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfeesupplementrequest"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/orderimporthandling"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/orderimporthandlingevent"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/orderlifecycleevent"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/orderlockrecord"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/orderpersonnel"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/orderreleasepod"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/ordershippingdocument"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/orderunlockrequest"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/seadocumentmodechangeevent"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/seadocumentvoidevent"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/seaorderreassignmentevent"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/seaordersplitevent"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/seaordersplitresult"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/seasharedcontainerallocation"
)

func (r *orderRepo) DeleteDraft(ctx context.Context, organizationID, actorID, id uuid.UUID, expectedVersion uint64, reason string) error {
	return r.data.WithTx(ctx, func(tx *ent.Tx) error {
		target := tx.Order.Query().Where(orderent.IDEQ(id), orderent.OrganizationIDEQ(organizationID))
		snapshot, err := target.Clone().Only(ctx)
		if err != nil {
			return mapEntError(err, biz.ErrOrderNotFound, nil)
		}

		businessType := biz.OrderBusinessType(snapshot.BusinessType)
		var existing *ent.Order
		var seaLink *ent.SeaMasterBillOrderLink
		var air *airMasterLockContext
		switch {
		case businessType.IsSea():
			seaLink, err = findSeaDraftDeleteLink(ctx, tx, organizationID, id)
			if err != nil {
				return err
			}
			existing, err = target.ForUpdate().Only(ctx)
		case businessType.IsAir():
			existing, air, err = lockAirLifecycleTarget(ctx, tx, organizationID, id)
			if errors.Is(err, biz.ErrAirWaybillConflict) {
				return biz.ErrOrderDeleteConflict
			}
		default:
			existing, err = target.ForUpdate().Only(ctx)
		}
		if err != nil {
			return mapEntError(err, biz.ErrOrderNotFound, nil)
		}
		if existing.Version != expectedVersion {
			return biz.ErrOrderDeleteConflict
		}
		if err := biz.ValidateOrderDraftDeletionState(businessType, biz.OrderFlowStatus(existing.FlowStatus),
			biz.OrderTerminationStatus(existing.TerminationStatus), biz.OrderClosureStatus(existing.ClosureStatus), existing.LockedAt != nil); err != nil {
			return err
		}
		if err := checkOrderDraftDeleteDependencies(ctx, tx, id); err != nil {
			return err
		}
		creationEvent, err := orderDraftCreationEvent(ctx, tx, existing)
		if err != nil {
			return err
		}
		if businessType.IsImport() {
			if err := checkImportHandlingDraftDelete(ctx, tx, id); err != nil {
				return err
			}
		}
		if err := deleteOrderDraftSetup(ctx, tx, id); err != nil {
			return err
		}
		if creationEvent != nil {
			if err := tx.OrderLifecycleEvent.DeleteOneID(creationEvent.ID).Exec(ctx); err != nil {
				return err
			}
		}

		var masterNo, houseNo string
		if businessType.IsSea() {
			masterNo, houseNo, err = deleteSeaDraftDocuments(ctx, tx, existing, seaLink)
		} else {
			masterNo, houseNo, err = deleteAirDraftDocuments(ctx, tx, existing, air)
		}
		if err != nil {
			return err
		}
		if err := tx.Order.DeleteOneID(id).Exec(ctx); err != nil {
			return err
		}
		return writeAudit(ctx, tx.AuditLog, &biz.AuditEvent{
			OrganizationID: &organizationID, UserID: &actorID, Action: "order.delete",
			ResourceType: "order", ResourceID: id.String(), Result: "success",
			Details: map[string]string{
				"order_no": existing.OrderNo, "business_type": string(businessType),
				"customer_id": existing.CustomerID.String(), "master_no": masterNo, "house_no": houseNo,
				"reason": reason,
			},
		})
	})
}

func orderDraftCreationEvent(ctx context.Context, tx *ent.Tx, order *ent.Order) (*ent.OrderLifecycleEvent, error) {
	events, err := tx.OrderLifecycleEvent.Query().Where(orderlifecycleevent.OrderIDEQ(order.ID)).Limit(2).All(ctx)
	if err != nil || len(events) == 0 {
		return nil, err
	}
	// 正常开单会写入一条初始节点；任何后续流转、恢复、结案或来源记录都禁止删除。
	event := events[0]
	if len(events) == 1 && event.Action == "create" && event.Dimension == orderlifecycleevent.DimensionFLOW &&
		event.ToStatus == string(order.FlowStatus) && event.FromStatus == nil && event.OperatorID != nil &&
		event.Reason == nil && event.ReferenceType == nil && event.ReferenceID == nil {
		return event, nil
	}
	return nil, biz.NewOrderDeleteBlocked("订单已有订单生命周期记录，不能删除")
}

func checkImportHandlingDraftDelete(ctx context.Context, tx *ent.Tx, id uuid.UUID) error {
	row, err := tx.OrderImportHandling.Query().Where(orderimporthandling.OrderIDEQ(id)).Only(ctx)
	if ent.IsNotFound(err) {
		return nil
	}
	if err != nil {
		return err
	}
	var handling biz.OrderImportHandling
	if err := json.Unmarshal(row.State, &handling); err != nil {
		return err
	}
	if biz.ImportHandlingFlow(&handling) != biz.OrderFlowImportNotApplicable {
		return biz.NewOrderDeleteBlocked("订单已有已承接的进口服务，不能删除")
	}
	return nil
}

func checkOrderDraftDeleteDependencies(ctx context.Context, tx *ent.Tx, id uuid.UUID) error {
	checks := []struct {
		record string
		exists func(context.Context) (bool, error)
	}{
		{"订单费用", tx.OrderFee.Query().Where(orderfee.OrderIDEQ(id)).Exist},
		{"财务账单明细", tx.FinanceBillLine.Query().Where(financebillline.OrderIDEQ(id)).Exist},
		{"费用审核记录", tx.OrderFeeReviewEvent.Query().Where(orderfeereviewevent.OrderIDEQ(id)).Exist},
		{"费用补录申请", tx.OrderFeeSupplementRequest.Query().Where(orderfeesupplementrequest.OrderIDEQ(id)).Exist},
		{"费用更正申请", tx.OrderFeeCorrectionRequest.Query().Where(orderfeecorrectionrequest.OrderIDEQ(id)).Exist},
		{"提成申请明细", tx.FinanceCommissionApplicationLine.Query().Where(financecommissionapplicationline.OrderIDEQ(id)).Exist},
		{"审核锁定记录", tx.OrderLockRecord.Query().Where(orderlockrecord.OrderIDEQ(id)).Exist},
		{"解锁申请", tx.OrderUnlockRequest.Query().Where(orderunlockrequest.OrderIDEQ(id)).Exist},
		{"进口服务事件", tx.OrderImportHandlingEvent.Query().Where(orderimporthandlingevent.OrderIDEQ(id)).Exist},
		{"订单附件", tx.OrderAttachment.Query().Where(orderattachment.OrderIDEQ(id)).Exist},
		{"实际集装箱", tx.OrderContainer.Query().Where(ordercontainer.OrderIDEQ(id)).Exist},
		{"实际货物明细", tx.OrderCargoItem.Query().Where(ordercargoitem.OrderIDEQ(id)).Exist},
		{"订单提单记录", tx.OrderShippingDocument.Query().Where(ordershippingdocument.OrderIDEQ(id)).Exist},
		{"放货凭证", tx.OrderReleasePod.Query().Where(orderreleasepod.OrderIDEQ(id)).Exist},
		{"异常事件", tx.OrderAbnormalCase.Query().Where(orderabnormalcase.OrderIDEQ(id)).Exist},
		{"海运共享箱分配", tx.SeaSharedContainerAllocation.Query().Where(seasharedcontainerallocation.OrderIDEQ(id)).Exist},
		{"海运拆票事件", tx.SeaOrderSplitEvent.Query().Where(seaordersplitevent.SourceOrderIDEQ(id)).Exist},
		{"海运拆票结果", tx.SeaOrderSplitResult.Query().Where(seaordersplitresult.OrderIDEQ(id)).Exist},
		{"海运改配事件", tx.SeaOrderReassignmentEvent.Query().Where(seaorderreassignmentevent.OrderIDEQ(id)).Exist},
		{"海运单证模式变更事件", tx.SeaDocumentModeChangeEvent.Query().Where(seadocumentmodechangeevent.OrderIDEQ(id)).Exist},
		{"海运单证作废事件", tx.SeaDocumentVoidEvent.Query().Where(seadocumentvoidevent.OrderIDEQ(id)).Exist},
		{"空运计费重确认", tx.AirWeightConfirmation.Query().Where(airweightconfirmation.TargetIDEQ(id)).Exist},
	}
	for _, check := range checks {
		exists, err := check.exists(ctx)
		if err != nil {
			return err
		}
		if exists {
			return biz.NewOrderDeleteBlocked("订单已有" + check.record + "，不能删除")
		}
	}
	return nil
}

func deleteOrderDraftSetup(ctx context.Context, tx *ent.Tx, id uuid.UUID) error {
	deletes := []func(context.Context) (int, error){
		tx.OrderCargoCategory.Delete().Where(ordercargocategory.OrderIDEQ(id)).Exec,
		tx.OrderContainerRequest.Delete().Where(ordercontainerrequest.OrderIDEQ(id)).Exec,
		tx.OrderPersonnel.Delete().Where(orderpersonnel.OrderIDEQ(id)).Exec,
		tx.OrderCommissionAttribution.Delete().Where(ordercommissionattribution.OrderIDEQ(id)).Exec,
		tx.OrderImportHandling.Delete().Where(orderimporthandling.OrderIDEQ(id)).Exec,
	}
	for _, deleteRows := range deletes {
		if _, err := deleteRows(ctx); err != nil {
			return err
		}
	}
	return nil
}
