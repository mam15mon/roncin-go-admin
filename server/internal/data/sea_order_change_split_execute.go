package data

import (
	"context"

	"github.com/google/uuid"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	seaorderspliteventent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seaordersplitevent"
)

func (r *seaOrderChangeRepo) ExecuteSplit(ctx context.Context, organizationID, actorID uuid.UUID, input *biz.SeaOrderSplitInput, audit *biz.AuditEvent) (*biz.SeaOrderSplitEvent, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}

	existingEvent, err := client.SeaOrderSplitEvent.Query().
		Where(
			seaorderspliteventent.OrganizationIDEQ(organizationID),
			seaorderspliteventent.IdempotencyKeyEQ(input.IdempotencyKey),
		).
		WithResults().
		Only(ctx)
	if err != nil && !ent.IsNotFound(err) {
		return nil, err
	}
	if err == nil && existingEvent != nil {
		if existingEvent.RequestFingerprint != input.RequestFingerprint {
			return nil, biz.ErrSeaOrderSplitIdempotencyConflict
		}
		return replaySeaOrderSplit(existingEvent), nil
	}

	var splitEventResult *biz.SeaOrderSplitEvent
	err = r.data.WithTx(ctx, func(tx *ent.Tx) error {
		split := seaOrderSplitExecContext{
			client:         tx.Client(),
			tx:             tx,
			organizationID: organizationID,
			actorID:        actorID,
			input:          input,
		}
		if err := split.lockAndValidate(ctx); err != nil {
			return err
		}
		// 改配和订单生命周期记录会引用这条拆票事件。
		if err := split.createSplitEvent(ctx); err != nil {
			return err
		}
		if err := split.writeResultOrders(ctx); err != nil {
			return err
		}
		// 共享箱分配会引用对应结果票的 HBL。
		if err := split.syncHouseBills(ctx); err != nil {
			return err
		}
		if err := split.splitCargoAndContainers(ctx); err != nil {
			return err
		}
		if err := split.transferDraftFees(ctx); err != nil {
			return err
		}
		if err := split.copyAttachmentReferences(ctx); err != nil {
			return err
		}
		if err := split.rebuildContainerPlans(ctx); err != nil {
			return err
		}
		if err := split.finishSourceOrder(ctx); err != nil {
			return err
		}
		result, err := split.recordResults(ctx)
		if err != nil {
			return err
		}
		splitEventResult = result
		return split.writeSplitAudit(ctx, audit, len(result.Results))
	})

	if err != nil {
		return nil, err
	}
	return splitEventResult, nil
}

// seaOrderSplitExecContext 保存一次拆票在同一事务中读写的数据。
type seaOrderSplitExecContext struct {
	client         *ent.Client
	tx             *ent.Tx
	organizationID uuid.UUID
	actorID        uuid.UUID
	input          *biz.SeaOrderSplitInput

	sourceOrder          *ent.Order
	locked               seaOrderSplitLockedRows
	movesFees            bool
	createdOrderNumbers  map[string]string
	containerToResultKey map[uuid.UUID]string
	beforeContainerPlans []*ent.OrderContainerRequest

	targetInputs      map[string]*biz.SeaOrderSplitTargetInput
	targetEntities    map[string]*seaOrderSplitTargetEntities
	results           seaOrderSplitResultState
	originalResultKey string
	// 取汇率日因目标航程变化的订单，在费用迁移后统一重取周汇率。
	rateRefreshOrderIDs []uuid.UUID

	splitEventID         uuid.UUID
	savedSplitEvent      *ent.SeaOrderSplitEvent
	reassignmentEventIDs []uuid.UUID
}

type seaOrderSplitLockedRows struct {
	activeLink            *ent.SeaMasterBillOrderLink
	masterBills           map[uuid.UUID]*ent.SeaMasterBill
	voyages               map[uuid.UUID]*ent.SeaTransportExecution
	houseBills            []*ent.SeaHouseBill
	currentHouseBill      *ent.SeaHouseBill
	cargoItems            []*ent.OrderCargoItem
	cargoItemsByID        map[uuid.UUID]*ent.OrderCargoItem
	containers            []*ent.OrderContainer
	containersByID        map[uuid.UUID]*ent.OrderContainer
	sharedContainerIDs    []uuid.UUID
	sharedContainers      map[uuid.UUID]*ent.SeaSharedContainer
	sharedAllocations     []*ent.SeaSharedContainerAllocation
	sharedAllocationsByID map[uuid.UUID]*ent.SeaSharedContainerAllocation
	fees                  []*ent.OrderFee
	feesByID              map[uuid.UUID]*ent.OrderFee
	attachments           []*ent.OrderAttachment
}

type seaOrderSplitResultState struct {
	orderIDs           map[string]uuid.UUID
	orderNos           map[string]string
	finalMasterBillIDs map[string]uuid.UUID
	houseBills         map[string]*ent.SeaHouseBill
	cargoTotals        map[string]*seaOrderSplitCargoTotals
	cargoIDMaps        map[string]map[string]string
	retainedCargoIDs   map[string][]string
	allocationIDMaps   map[string]map[string]string
	feeIDMaps          map[string]map[string]string
	containerPlans     map[string][]map[string]interface{}
}
