package data

import (
	"context"
	"time"

	"github.com/google/uuid"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	orderent "github.com/roncin/roncin-go-admin/server/internal/data/ent/order"
	orderattachmentent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderattachment"
	ordercargoitement "github.com/roncin/roncin-go-admin/server/internal/data/ent/ordercargoitem"
	ordercontainerent "github.com/roncin/roncin-go-admin/server/internal/data/ent/ordercontainer"
	seahousebillent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seahousebill"
	seamasterbillorderlinkent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seamasterbillorderlink"
	seasharedcontainerent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seasharedcontainer"
	seasharedcontainerallocationent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seasharedcontainerallocation"
)

func (s *seaOrderSplitExecContext) lockAndValidate(ctx context.Context) error {
	if err := s.lockSourceOrder(ctx); err != nil {
		return err
	}
	if err := s.reserveResultOrderNumbers(ctx); err != nil {
		return err
	}
	if err := s.lockTransport(ctx); err != nil {
		return err
	}
	if err := s.validateCandidateTargets(ctx); err != nil {
		return err
	}
	if err := s.lockCargoItems(ctx); err != nil {
		return err
	}
	if err := s.lockHouseBills(ctx); err != nil {
		return err
	}
	if err := s.lockContainers(ctx); err != nil {
		return err
	}
	if err := s.lockSharedAllocations(ctx); err != nil {
		return err
	}
	if err := s.lockFees(ctx); err != nil {
		return err
	}
	if err := s.lockAttachments(ctx); err != nil {
		return err
	}
	if err := s.checkDownstreamFinance(ctx); err != nil {
		return err
	}

	// 用锁内读取的数据重验结果票结构、归属与守恒。
	if err := s.validateNewHouseBills(); err != nil {
		return err
	}
	if err := s.validateContainerAssignments(); err != nil {
		return err
	}
	if err := s.validateCargoAssignments(); err != nil {
		return err
	}
	return s.validateFeeAssignments()
}

func (s *seaOrderSplitExecContext) lockSourceOrder(ctx context.Context) error {
	// 锁序 1: 锁定源订单 Order
	sourceOrder, queryErr := s.client.Order.Query().
		Where(orderent.IDEQ(s.input.OrderID), orderent.OrganizationIDEQ(s.organizationID)).
		ForUpdate().
		Only(ctx)
	if queryErr != nil {
		return mapEntError(queryErr, biz.ErrOrderNotFound, nil)
	}
	movesFees := false
	for _, result := range s.input.Results {
		if result.ResultRole == biz.ResultRoleCreated && len(result.DraftFeeIDs) > 0 {
			movesFees = true
		}
	}
	if movesFees && (sourceOrder.FeeReviewStatus == orderent.FeeReviewStatusPENDING || sourceOrder.FeeReviewStatus == orderent.FeeReviewStatusAPPROVED) {
		return biz.ErrFeeReviewFrozen
	}
	if err := ensureOrderBusinessEditable(ctx, s.tx, sourceOrder); err != nil {
		return err
	}

	if s.input.ExpectedVersions == nil || s.input.ExpectedVersions.OrderVersion == 0 || sourceOrder.Version != s.input.ExpectedVersions.OrderVersion {
		return biz.ErrSeaOrderSplitVersionConflict
	}

	// 内嵌改配目标必须携带外部确认（领域层已校验，锁内兜底防 nil 解引用）
	hasNonCurrentTarget := false
	for _, t := range s.input.Targets {
		if t != nil && t.TargetType != biz.SplitTargetTypeCurrent {
			hasNonCurrentTarget = true
			break
		}
	}
	if hasNonCurrentTarget && s.input.Confirmation == nil {
		return biz.MetadataError(biz.ErrSeaOrderSplitInvalidArgument, map[string]string{
			"reason": "CONFIRMATION_REQUIRED",
		})
	}

	if sourceOrder.BusinessType != orderent.BusinessTypeSE {
		return biz.ErrSeaOrderSplitBlocked
	}
	if sourceOrder.TerminationStatus != orderent.TerminationStatusACTIVE {
		return biz.ErrSeaOrderSplitBlocked
	}

	s.sourceOrder = sourceOrder
	s.movesFees = movesFees
	return nil
}

func (s *seaOrderSplitExecContext) reserveResultOrderNumbers(ctx context.Context) error {
	// 锁序 2: 组织订单号码序列：预先分配订单号
	allocatedAt := time.Now().UTC()
	createdOrdersCount := 0
	for _, r := range s.input.Results {
		if r.ResultRole == biz.ResultRoleCreated {
			createdOrdersCount++
		}
	}

	s.createdOrderNumbers = make(map[string]string, createdOrdersCount)
	for _, r := range s.input.Results {
		if r.ResultRole == biz.ResultRoleCreated {
			rule, sequence, allocErr := allocateNumberInTx(ctx, s.tx, s.organizationID, biz.DocumentTypeOrder, allocatedAt)
			if allocErr != nil {
				return allocErr
			}
			num, fmtErr := biz.FormatAllocatedNumber(allocatedAt, rule, sequence, string(biz.OrderBusinessSE))
			if fmtErr != nil {
				return fmtErr
			}
			s.createdOrderNumbers[r.ClientResultKey] = num
		}
	}
	return nil
}

func (s *seaOrderSplitExecContext) lockCargoItems(ctx context.Context) error {
	// 锁序 6：先校验外部确认附件，再按主键锁定货物。
	if s.input.Confirmation != nil {
		if err := validateConfirmationAttachment(ctx, s.client, s.organizationID, s.input.OrderID, s.input.Confirmation); err != nil {
			return err
		}
	}
	cargoItems, err := s.client.OrderCargoItem.Query().
		Where(ordercargoitement.OrderIDEQ(s.sourceOrder.ID)).
		Order(ordercargoitement.ByID()).
		ForUpdate().
		All(ctx)
	if err != nil {
		return err
	}
	if s.input.ExpectedVersions.CargoItemVersions == nil || len(s.input.ExpectedVersions.CargoItemVersions) != len(cargoItems) {
		return biz.ErrSeaOrderSplitVersionConflict
	}
	s.locked.cargoItemsByID = make(map[uuid.UUID]*ent.OrderCargoItem, len(cargoItems))
	for _, ci := range cargoItems {
		expV, ok := s.input.ExpectedVersions.CargoItemVersions[ci.ID]
		if !ok || expV == 0 || ci.Version != expV {
			return biz.ErrSeaOrderSplitVersionConflict
		}
		s.locked.cargoItemsByID[ci.ID] = ci
	}
	s.locked.cargoItems = cargoItems
	return nil
}

func (s *seaOrderSplitExecContext) lockHouseBills(ctx context.Context) error {
	// 锁序 7：按主键锁定 HBL。
	hbls, err := s.client.SeaHouseBill.Query().
		Where(seahousebillent.OrderIDEQ(s.sourceOrder.ID)).
		Order(seahousebillent.ByID()).
		ForUpdate().
		All(ctx)
	if err != nil {
		return err
	}

	var curHBL *ent.SeaHouseBill
	for _, h := range hbls {
		if h.Status != seahousebillent.StatusVOIDED {
			if h.Status != seahousebillent.StatusDRAFT {
				return biz.ErrSeaOrderSplitBlocked
			}
			curHBL = h
			break
		}
	}
	if s.locked.activeLink.DocumentStructure == seamasterbillorderlinkent.DocumentStructureHOUSE && curHBL == nil {
		return biz.ErrSeaHouseBillNotFound
	}
	// HOUSE 拆票必须携带唯一当前 HBL 的非零期望版本；缺失或为 0 属于参数错误
	if s.input.ExpectedVersions.CurrentHBLVersion == nil || *s.input.ExpectedVersions.CurrentHBLVersion == 0 {
		return biz.MetadataError(biz.ErrSeaOrderSplitInvalidArgument, map[string]string{
			"reason": "CURRENT_HBL_VERSION_REQUIRED",
		})
	}
	if curHBL == nil || curHBL.Version != *s.input.ExpectedVersions.CurrentHBLVersion {
		return biz.ErrSeaOrderSplitVersionConflict
	}
	s.locked.houseBills = hbls
	s.locked.currentHouseBill = curHBL
	return nil
}

func (s *seaOrderSplitExecContext) lockContainers(ctx context.Context) error {
	// 锁序 8：按主键锁定独占箱。
	containers, err := s.client.OrderContainer.Query().
		Where(ordercontainerent.OrderIDEQ(s.sourceOrder.ID)).
		Order(ordercontainerent.ByID()).
		ForUpdate().
		All(ctx)
	if err != nil {
		return err
	}
	s.locked.containersByID = make(map[uuid.UUID]*ent.OrderContainer, len(containers))
	for _, c := range containers {
		s.locked.containersByID[c.ID] = c
	}
	// 独占箱将被移动并递增版本，期望版本 Map 必须完整覆盖且非零；
	// 缺 Map、缺 key 或版本为 0 属于参数错误，版本不一致返回 409。
	if len(containers) > 0 {
		if s.input.ExpectedVersions.ContainerVersions == nil {
			return biz.MetadataError(biz.ErrSeaOrderSplitInvalidArgument, map[string]string{
				"reason": "CONTAINER_VERSION_REQUIRED",
			})
		}
		if len(s.input.ExpectedVersions.ContainerVersions) != len(containers) {
			return biz.MetadataError(biz.ErrSeaOrderSplitInvalidArgument, map[string]string{
				"reason": "CONTAINER_VERSION_REQUIRED",
			})
		}
		for _, c := range containers {
			expV, ok := s.input.ExpectedVersions.ContainerVersions[c.ID]
			if !ok || expV == 0 {
				return biz.MetadataError(biz.ErrSeaOrderSplitInvalidArgument, map[string]string{
					"reason":       "CONTAINER_VERSION_REQUIRED",
					"container_id": c.ID.String(),
				})
			}
			if c.Version != expV {
				return biz.ErrSeaOrderSplitVersionConflict
			}
		}
	}
	s.locked.containers = containers
	return nil
}

func (s *seaOrderSplitExecContext) lockSharedAllocations(ctx context.Context) error {
	// 锁序 9：共享箱及其分配。
	// 共享箱固定锁序：先无锁定位本订单分配所属共享箱 ID，按序锁定 SharedContainer，
	// 再锁定 Allocation，并在锁内重验分配集合未漂移；与共享箱工作台/删除路径的
	// SharedContainer → Allocation 顺序保持一致，避免跨操作死锁。
	preReadAllocIDs, err := s.client.SeaSharedContainerAllocation.Query().
		Where(
			seasharedcontainerallocationent.OrganizationIDEQ(s.organizationID),
			seasharedcontainerallocationent.OrderIDEQ(s.sourceOrder.ID),
		).
		Order(seasharedcontainerallocationent.ByID()).
		IDs(ctx)
	if err != nil {
		return err
	}
	preReadAllocIDSet := make(map[uuid.UUID]struct{}, len(preReadAllocIDs))
	sharedContainerIDs := make([]uuid.UUID, 0, len(preReadAllocIDs))
	for _, allocID := range preReadAllocIDs {
		preReadAllocIDSet[allocID] = struct{}{}
	}
	if len(preReadAllocIDs) > 0 {
		scIDRows, err := s.client.SeaSharedContainerAllocation.Query().
			Where(
				seasharedcontainerallocationent.OrganizationIDEQ(s.organizationID),
				seasharedcontainerallocationent.IDIn(preReadAllocIDs...),
			).
			Select(seasharedcontainerallocationent.FieldSharedContainerID).
			All(ctx)
		if err != nil {
			return err
		}
		for _, row := range scIDRows {
			sharedContainerIDs = append(sharedContainerIDs, row.SharedContainerID)
		}
	}
	sharedContainerIDs = sortAndDeduplicateUUIDs(sharedContainerIDs)
	s.locked.sharedContainers = make(map[uuid.UUID]*ent.SeaSharedContainer, len(sharedContainerIDs))
	for _, scID := range sharedContainerIDs {
		sc, err := s.client.SeaSharedContainer.Query().
			Where(
				seasharedcontainerent.IDEQ(scID),
				seasharedcontainerent.OrganizationIDEQ(s.organizationID),
			).
			ForUpdate().
			Only(ctx)
		if err != nil {
			return err
		}
		s.locked.sharedContainers[scID] = sc
	}
	sharedAllocs, err := s.client.SeaSharedContainerAllocation.Query().
		Where(
			seasharedcontainerallocationent.OrganizationIDEQ(s.organizationID),
			seasharedcontainerallocationent.OrderIDEQ(s.sourceOrder.ID),
		).
		Order(seasharedcontainerallocationent.ByID()).
		ForUpdate().
		All(ctx)
	if err != nil {
		return err
	}
	if len(sharedAllocs) != len(preReadAllocIDs) {
		return biz.ErrSeaOrderSplitVersionConflict
	}
	s.locked.sharedAllocationsByID = make(map[uuid.UUID]*ent.SeaSharedContainerAllocation, len(sharedAllocs))
	for _, sa := range sharedAllocs {
		if _, seen := preReadAllocIDSet[sa.ID]; !seen {
			return biz.ErrSeaOrderSplitVersionConflict
		}
		s.locked.sharedAllocationsByID[sa.ID] = sa
	}
	// 拆票修改共享箱 Allocation 前，所有受影响共享箱必须携带完整且非零的期望版本；
	// 缺 Map、缺 key 或版本为 0 属于参数错误，版本不一致返回 409。
	if len(sharedContainerIDs) > 0 {
		if s.input.ExpectedVersions.SharedContainerVersions == nil {
			return biz.MetadataError(biz.ErrSeaOrderSplitInvalidArgument, map[string]string{
				"reason": "SHARED_CONTAINER_VERSION_REQUIRED",
			})
		}
		for _, scID := range sharedContainerIDs {
			expV, ok := s.input.ExpectedVersions.SharedContainerVersions[scID]
			if !ok || expV == 0 {
				return biz.MetadataError(biz.ErrSeaOrderSplitInvalidArgument, map[string]string{
					"reason":              "SHARED_CONTAINER_VERSION_REQUIRED",
					"shared_container_id": scID.String(),
				})
			}
			if sc := s.locked.sharedContainers[scID]; sc.Version != expV {
				return biz.ErrSeaOrderSplitVersionConflict
			}
		}
	}
	s.locked.sharedAllocations = sharedAllocs
	s.locked.sharedContainerIDs = sharedContainerIDs
	return nil
}

func (s *seaOrderSplitExecContext) lockAttachments(ctx context.Context) error {
	// 锁序 11: 附件资产与引用 (UUID 升序锁定) 并精确核对指纹
	orderAttachments, err := s.client.OrderAttachment.Query().
		Where(orderattachmentent.OrderIDEQ(s.sourceOrder.ID)).
		Order(orderattachmentent.ByID()).
		ForUpdate().
		All(ctx)
	if err != nil {
		return err
	}
	attItems := make([]*biz.SeaOrderSplitAttachmentItem, 0, len(orderAttachments))
	for _, oa := range orderAttachments {
		attItems = append(attItems, &biz.SeaOrderSplitAttachmentItem{
			ID:      oa.ID,
			AssetID: oa.AssetID,
			DocType: oa.DocType,
		})
	}
	currentAttFp := biz.ComputeAttachmentFingerprint(attItems)
	if s.input.ExpectedVersions.AttachmentReferenceFingerprint == "" || s.input.ExpectedVersions.AttachmentReferenceFingerprint != currentAttFp {
		return biz.ErrSeaOrderSplitVersionConflict
	}
	s.locked.attachments = orderAttachments
	return nil
}
