package data

import (
	"context"

	"github.com/google/uuid"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	seamasterbillent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seamasterbill"
	seamasterbillorderlinkent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seamasterbillorderlink"
	seatransportexecutionent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seatransportexecution"
)

func (s *seaOrderSplitExecContext) lockTransport(ctx context.Context) error {
	// 锁序 3-5: 涉及的 MBL, Links, TEs (UUID 升序锁定)
	// 1) 先无锁定位当前 Link
	activeLink, linkErr := s.client.SeaMasterBillOrderLink.Query().
		Where(
			seamasterbillorderlinkent.OrderIDEQ(s.sourceOrder.ID),
			seamasterbillorderlinkent.OrganizationIDEQ(s.organizationID),
			seamasterbillorderlinkent.StatusEQ(seamasterbillorderlinkent.StatusACTIVE),
		).
		Select(seamasterbillorderlinkent.FieldID, seamasterbillorderlinkent.FieldMasterBillID, seamasterbillorderlinkent.FieldTransportExecutionID).
		Only(ctx)
	if linkErr != nil {
		if ent.IsNotFound(linkErr) {
			return biz.ErrSeaOrderSplitBlocked
		}
		return linkErr
	}

	mblIDsToLock := []uuid.UUID{activeLink.MasterBillID}
	for _, t := range s.input.Targets {
		if t.CandidateID != nil && *t.CandidateID != uuid.Nil {
			mblIDsToLock = append(mblIDsToLock, *t.CandidateID)
		}
	}
	mblIDsToLock = sortAndDeduplicateUUIDs(mblIDsToLock)

	s.locked.masterBills = make(map[uuid.UUID]*ent.SeaMasterBill, len(mblIDsToLock))
	teIDsToLock := make([]uuid.UUID, 0, len(mblIDsToLock)+len(s.input.Targets))
	teIDsToLock = append(teIDsToLock, activeLink.TransportExecutionID)
	for _, t := range s.input.Targets {
		if t.CandidateTEID != nil && *t.CandidateTEID != uuid.Nil {
			teIDsToLock = append(teIDsToLock, *t.CandidateTEID)
		}
	}
	for _, mblID := range mblIDsToLock {
		mbl, err := s.client.SeaMasterBill.Query().
			Where(seamasterbillent.IDEQ(mblID), seamasterbillent.BusinessTypeEQ("SE"), seamasterbillent.OrganizationIDEQ(s.organizationID)).
			ForUpdate().
			Only(ctx)
		if err != nil {
			return mapEntError(err, biz.ErrSeaMasterBillNotFound, nil)
		}
		if _, err := querySeaMasterBillActiveMemberLinks(ctx, s.client, s.organizationID, mblID, false); err != nil {
			return err
		}
		s.locked.masterBills[mblID] = mbl
	}
	if s.locked.masterBills[activeLink.MasterBillID].Status != seamasterbillent.StatusDRAFT {
		return biz.ErrSeaOrderSplitBlocked
	}

	// 锁序 4: 锁定 Link 并重验它仍为该 Order 唯一 ACTIVE 且字段未变
	lockedActiveLink, err := s.client.SeaMasterBillOrderLink.Query().
		Where(seamasterbillorderlinkent.IDEQ(activeLink.ID)).
		ForUpdate().
		Only(ctx)
	if err != nil {
		return err
	}
	if lockedActiveLink.OrderID != s.sourceOrder.ID || lockedActiveLink.OrganizationID != s.organizationID ||
		lockedActiveLink.Status != seamasterbillorderlinkent.StatusACTIVE || lockedActiveLink.MasterBillID != activeLink.MasterBillID {
		return biz.ErrSeaOrderSplitBlocked
	}
	activeLinkCount, err := s.client.SeaMasterBillOrderLink.Query().
		Where(
			seamasterbillorderlinkent.OrderIDEQ(s.sourceOrder.ID),
			seamasterbillorderlinkent.OrganizationIDEQ(s.organizationID),
			seamasterbillorderlinkent.StatusEQ(seamasterbillorderlinkent.StatusACTIVE),
		).
		Count(ctx)
	if err != nil {
		return err
	}
	if activeLinkCount != 1 {
		return biz.ErrSeaOrderSplitBlocked
	}
	if s.input.ExpectedVersions.LinkVersion == 0 || lockedActiveLink.Version != s.input.ExpectedVersions.LinkVersion {
		return biz.ErrSeaOrderSplitVersionConflict
	}
	if lockedActiveLink.DocumentStructure != seamasterbillorderlinkent.DocumentStructureHOUSE {
		return biz.ErrSeaOrderSplitBlocked
	}

	// 锁序 5: 锁定 TE
	teIDsToLock = sortAndDeduplicateUUIDs(teIDsToLock)
	s.locked.voyages = make(map[uuid.UUID]*ent.SeaTransportExecution, len(teIDsToLock))
	for _, teID := range teIDsToLock {
		te, err := s.client.SeaTransportExecution.Query().
			Where(seatransportexecutionent.IDEQ(teID), seatransportexecutionent.OrganizationIDEQ(s.organizationID)).
			ForUpdate().
			Only(ctx)
		if err != nil {
			return err
		}
		s.locked.voyages[teID] = te
	}
	s.locked.activeLink = lockedActiveLink
	return nil
}

func (s *seaOrderSplitExecContext) validateCandidateTargets(ctx context.Context) error {
	// 锁后精确核对所有候选 MBL/TE 版本与目标输入兼容性
	for _, t := range s.input.Targets {
		if t.CandidateID != nil && *t.CandidateID != uuid.Nil {
			candID := *t.CandidateID
			candMBL := s.locked.masterBills[candID]
			if candMBL == nil || t.CandidateVersion == nil || candMBL.Version != *t.CandidateVersion ||
				t.CandidateTEID == nil || *t.CandidateTEID == uuid.Nil {
				return biz.ErrSeaOrderSplitVersionConflict
			}
			if candMBL.Status != seamasterbillent.StatusDRAFT {
				return biz.ErrSeaOrderSplitBlocked
			}
			if s.input.ExpectedVersions.CandidateMBLVersions == nil {
				return biz.ErrSeaOrderSplitVersionConflict
			}
			expCandVer, hasMblVer := s.input.ExpectedVersions.CandidateMBLVersions[candID]
			if !hasMblVer || expCandVer == 0 || candMBL.Version != expCandVer {
				return biz.ErrSeaOrderSplitVersionConflict
			}

			candTE := s.locked.voyages[*t.CandidateTEID]
			if candTE == nil {
				return biz.ErrSeaTransportExecutionNotFound
			}
			if !seaMasterBillShippingLineConsistent(candMBL, candTE) {
				return biz.MetadataError(biz.ErrSeaOrderSplitBlocked, map[string]string{
					"reason": "CANDIDATE_MBL_SHIPPING_LINE_INCONSISTENT",
				})
			}
			shippingLineEnabled, err := enabledShippingLineExists(ctx, s.client, s.organizationID, candMBL.ShippingLineID, true)
			if err != nil {
				return err
			}
			if !shippingLineEnabled {
				return biz.MetadataError(biz.ErrSeaOrderSplitBlocked, map[string]string{
					"reason": "CANDIDATE_MBL_SHIPPING_LINE_UNAVAILABLE",
				})
			}
			if t.CandidateTEVersion == nil || candTE.Version != *t.CandidateTEVersion {
				return biz.ErrSeaOrderSplitVersionConflict
			}
			if s.input.ExpectedVersions.CandidateTEVersions == nil {
				return biz.ErrSeaOrderSplitVersionConflict
			}
			expTeVer, hasTeVer := s.input.ExpectedVersions.CandidateTEVersions[candTE.ID]
			if !hasTeVer || expTeVer == 0 || candTE.Version != expTeVer {
				return biz.ErrSeaOrderSplitVersionConflict
			}

			// 校验目标输入与候选权威 TE/MBL 是否一致 (允许不同于原票航程，但目标输入必须与候选一致)
			if t.MasterNo != "" {
				normInputMasterNo, err := biz.ValidateAndNormalizeSeaMasterNo(t.MasterNo)
				if err != nil {
					return err
				}
				if candMBL.NormalizedMasterNo != normInputMasterNo {
					return biz.MetadataError(biz.ErrSeaOrderSplitBlocked, map[string]string{
						"reason": "CANDIDATE_MBL_INPUT_MISMATCH",
					})
				}
			}
			if t.ShippingLineID != nil && *t.ShippingLineID != uuid.Nil && candMBL.ShippingLineID != *t.ShippingLineID {
				return biz.MetadataError(biz.ErrSeaOrderSplitBlocked, map[string]string{
					"reason": "CANDIDATE_MBL_INPUT_MISMATCH",
				})
			}
			if t.ShippingLineID != nil && *t.ShippingLineID != uuid.Nil && candTE.ShippingLineID != *t.ShippingLineID {
				return biz.MetadataError(biz.ErrSeaOrderSplitBlocked, map[string]string{
					"reason": "CANDIDATE_MBL_INPUT_MISMATCH",
				})
			}
			if t.VesselName != "" && candTE.VesselName != t.VesselName {
				return biz.MetadataError(biz.ErrSeaOrderSplitBlocked, map[string]string{
					"reason": "CANDIDATE_MBL_INPUT_MISMATCH",
				})
			}
			if t.VoyageNo != "" && candTE.VoyageNo != t.VoyageNo {
				return biz.MetadataError(biz.ErrSeaOrderSplitBlocked, map[string]string{
					"reason": "CANDIDATE_MBL_INPUT_MISMATCH",
				})
			}
			if t.OriginLocationID != nil && *t.OriginLocationID != uuid.Nil && (candTE.OriginLocationID == nil || *candTE.OriginLocationID != *t.OriginLocationID) {
				return biz.MetadataError(biz.ErrSeaOrderSplitBlocked, map[string]string{
					"reason": "CANDIDATE_MBL_INPUT_MISMATCH",
				})
			}
			if t.DischargeLocationID != nil && *t.DischargeLocationID != uuid.Nil && (candTE.DischargeLocationID == nil || *candTE.DischargeLocationID != *t.DischargeLocationID) {
				return biz.MetadataError(biz.ErrSeaOrderSplitBlocked, map[string]string{
					"reason": "CANDIDATE_MBL_INPUT_MISMATCH",
				})
			}
			if t.TransitLocationID != nil && *t.TransitLocationID != uuid.Nil && (candTE.TransitLocationID == nil || *candTE.TransitLocationID != *t.TransitLocationID) {
				return biz.MetadataError(biz.ErrSeaOrderSplitBlocked, map[string]string{
					"reason": "CANDIDATE_MBL_INPUT_MISMATCH",
				})
			}
			if t.ETD != "" {
				etdTime := parseOptionalTime(t.ETD)
				if etdTime == nil || candTE.Etd == nil || !etdTime.Equal(*candTE.Etd) {
					return biz.MetadataError(biz.ErrSeaOrderSplitBlocked, map[string]string{
						"reason": "CANDIDATE_MBL_INPUT_MISMATCH",
					})
				}
			}
			if t.ETA != "" {
				etaTime := parseOptionalTime(t.ETA)
				if etaTime == nil || candTE.Eta == nil || !etaTime.Equal(*candTE.Eta) {
					return biz.MetadataError(biz.ErrSeaOrderSplitBlocked, map[string]string{
						"reason": "CANDIDATE_MBL_INPUT_MISMATCH",
					})
				}
			}
		}
	}
	return nil
}
