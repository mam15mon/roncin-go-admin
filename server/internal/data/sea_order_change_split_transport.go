package data

import (
	"context"
	"encoding/json"
	"time"

	"github.com/google/uuid"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	seamasterbillorderlinkent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seamasterbillorderlink"
	seaorderreassignmenteventent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seaorderreassignmentevent"
)

type seaOrderSplitTargetEntities struct {
	MBL *ent.SeaMasterBill
	TE  *ent.SeaTransportExecution
}

func (s *seaOrderSplitExecContext) prepareTargets(ctx context.Context) error {
	s.targetInputs = make(map[string]*biz.SeaOrderSplitTargetInput)
	for _, t := range s.input.Targets {
		s.targetInputs[t.ClientTargetKey] = t
	}

	s.targetEntities = make(map[string]*seaOrderSplitTargetEntities)

	for _, target := range s.input.Targets {
		if target.TargetType == biz.SplitTargetTypeCandidate {
			if target.CandidateID != nil && *target.CandidateID != uuid.Nil {
				candMBL := s.locked.masterBills[*target.CandidateID]
				candTE := s.locked.voyages[*target.CandidateTEID]
				s.targetEntities[target.ClientTargetKey] = &seaOrderSplitTargetEntities{
					MBL: candMBL,
					TE:  candTE,
				}
			}
		} else if target.TargetType == biz.SplitTargetTypeNew {
			if _, exists := s.targetEntities[target.ClientTargetKey]; !exists {
				newMbl, newTE, createErr := createNewMasterBillInTx(ctx, s.tx, s.organizationID, target)
				if createErr != nil {
					return createErr
				}
				s.locked.masterBills[newMbl.ID] = newMbl
				s.locked.voyages[newTE.ID] = newTE
				s.targetEntities[target.ClientTargetKey] = &seaOrderSplitTargetEntities{
					MBL: newMbl,
					TE:  newTE,
				}
			}
		}
	}
	return nil
}

func (s *seaOrderSplitExecContext) applyOriginalOrderTarget(ctx context.Context, res *biz.SeaOrderSplitResultInput, target *biz.SeaOrderSplitTargetInput, now time.Time) error {
	s.originalResultKey = res.ClientResultKey
	s.results.orderIDs[res.ClientResultKey] = s.sourceOrder.ID
	s.results.orderNos[res.ClientResultKey] = s.sourceOrder.OrderNo

	finalMblID := s.locked.activeLink.MasterBillID
	if target.TargetType != biz.SplitTargetTypeCurrent {
		tEntity := s.targetEntities[target.ClientTargetKey]
		if tEntity == nil {
			return biz.ErrSeaOrderSplitInvalidArgument
		}
		reassignMblID := tEntity.MBL.ID
		reassignTEID := tEntity.TE.ID

		// 结束原票当前活动 Link
		if _, err := s.client.SeaMasterBillOrderLink.UpdateOneID(s.locked.activeLink.ID).
			SetStatus(seamasterbillorderlinkent.StatusENDED).
			SetEndedAt(now).
			SetVersion(s.locked.activeLink.Version + 1).
			Save(ctx); err != nil {
			return err
		}

		// 为原票创建目标 MBL 的最终 Link
		finalLinkBuilder := s.client.SeaMasterBillOrderLink.Create().
			SetID(uuid.Must(uuid.NewV7())).
			SetOrganizationID(s.organizationID).
			SetMasterBillID(reassignMblID).
			SetTransportExecutionID(reassignTEID).
			SetOrderID(s.sourceOrder.ID).
			SetDocumentStructure(seamasterbillorderlinkent.DocumentStructureHOUSE).
			SetStatus(seamasterbillorderlinkent.StatusACTIVE).
			SetStartedAt(now).
			SetVersion(1)
		finalLink, err := finalLinkBuilder.Save(ctx)
		if err != nil {
			return err
		}

		origBeforeReassignMap := map[string]interface{}{
			"schema_version": 1,
			"link_id":        s.locked.activeLink.ID,
			"link_version":   s.locked.activeLink.Version,
			"master_bill_id": s.locked.activeLink.MasterBillID,
			"master_no":      s.locked.masterBills[s.locked.activeLink.MasterBillID].MasterNo,
		}
		origAfterReassignMap := map[string]interface{}{
			"schema_version": 1,
			"link_id":        finalLink.ID,
			"link_version":   finalLink.Version,
			"master_bill_id": reassignMblID,
			"master_no":      s.locked.masterBills[reassignMblID].MasterNo,
		}
		origBeforeReassignBytes, err := json.Marshal(origBeforeReassignMap)
		if err != nil {
			return err
		}
		origAfterReassignBytes, err := json.Marshal(origAfterReassignMap)
		if err != nil {
			return err
		}

		reassignEvtID := uuid.Must(uuid.NewV7())
		reassignEvt, err := s.client.SeaOrderReassignmentEvent.Create().
			SetID(reassignEvtID).
			SetOrganizationID(s.organizationID).
			SetOrderID(s.sourceOrder.ID).
			SetOrderNo(s.sourceOrder.OrderNo).
			SetSplitEventID(s.splitEventID).
			SetIdempotencyKey(s.input.IdempotencyKey + ":reassign:" + res.ClientResultKey).
			SetRequestFingerprint(s.input.RequestFingerprint).
			SetPreviousMasterBillID(s.locked.activeLink.MasterBillID).
			SetTargetMasterBillID(reassignMblID).
			SetPreviousTransportExecutionID(s.locked.activeLink.TransportExecutionID).
			SetTargetTransportExecutionID(reassignTEID).
			SetPreviousLinkID(s.locked.activeLink.ID).
			SetTargetLinkID(finalLink.ID).
			SetPreviousLinkVersion(s.locked.activeLink.Version).
			SetTargetLinkVersion(1).
			SetReason("部分拆票原票改配").
			SetResponsibilityType(seaorderreassignmenteventent.ResponsibilityTypeOWN_COMPANY).
			SetBeforeSnapshot(origBeforeReassignBytes).
			SetAfterSnapshot(origAfterReassignBytes).
			SetCreatedBy(s.actorID).
			SetConfirmedByParty(s.input.Confirmation.ConfirmedByParty).
			SetConfirmedAt(s.input.Confirmation.ConfirmedAt).
			SetConfirmationNote(s.input.Confirmation.ConfirmationNote).
			SetNillableConfirmationAttachmentID(s.input.Confirmation.ConfirmationAttachmentID).
			Save(ctx)
		if err != nil {
			return err
		}
		s.reassignmentEventIDs = append(s.reassignmentEventIDs, reassignEvt.ID)
		finalMblID = reassignMblID

		// 更新原订单权威航程投影
		targetTE := s.locked.voyages[reassignTEID]
		updatedSource, err := s.updateOrderVoyage(ctx, s.sourceOrder.ID, targetTE)
		if err != nil {
			return err
		}
		if orderRateDayChanged(s.sourceOrder, updatedSource) {
			s.rateRefreshOrderIDs = append(s.rateRefreshOrderIDs, updatedSource.ID)
		}
	}
	s.results.finalMasterBillIDs[res.ClientResultKey] = finalMblID
	return nil
}

func (s *seaOrderSplitExecContext) linkChildOrder(ctx context.Context, res *biz.SeaOrderSplitResultInput, target *biz.SeaOrderSplitTargetInput, newOrder *ent.Order, now time.Time) error {
	// A.1: 新票必须先建立指向来源当前 MBL 的初始 ACTIVE Link!
	initialChildLinkBuilder := s.client.SeaMasterBillOrderLink.Create().
		SetID(uuid.Must(uuid.NewV7())).
		SetOrganizationID(s.organizationID).
		SetMasterBillID(s.locked.activeLink.MasterBillID).
		SetTransportExecutionID(s.locked.activeLink.TransportExecutionID).
		SetOrderID(newOrder.ID).
		SetDocumentStructure(seamasterbillorderlinkent.DocumentStructureHOUSE).
		SetStatus(seamasterbillorderlinkent.StatusACTIVE).
		SetStartedAt(now).
		SetVersion(1)
	initialChildLink, err := initialChildLinkBuilder.Save(ctx)
	if err != nil {
		return err
	}

	var finalMblID uuid.UUID
	var finalTEID uuid.UUID

	if target.TargetType == biz.SplitTargetTypeCurrent {
		finalMblID = s.locked.activeLink.MasterBillID
	} else {
		tEntity := s.targetEntities[target.ClientTargetKey]
		if tEntity == nil {
			return biz.ErrSeaOrderSplitInvalidArgument
		}
		finalMblID = tEntity.MBL.ID
		finalTEID = tEntity.TE.ID

		// 结束该新票自己的初始 Link
		if _, err := s.client.SeaMasterBillOrderLink.UpdateOneID(initialChildLink.ID).
			SetStatus(seamasterbillorderlinkent.StatusENDED).
			SetEndedAt(now).
			SetVersion(initialChildLink.Version + 1).
			Save(ctx); err != nil {
			return err
		}

		// 建立 final Link
		finalChildLinkBuilder := s.client.SeaMasterBillOrderLink.Create().
			SetID(uuid.Must(uuid.NewV7())).
			SetOrganizationID(s.organizationID).
			SetMasterBillID(finalMblID).
			SetTransportExecutionID(finalTEID).
			SetOrderID(newOrder.ID).
			SetDocumentStructure(seamasterbillorderlinkent.DocumentStructureHOUSE).
			SetStatus(seamasterbillorderlinkent.StatusACTIVE).
			SetStartedAt(now).
			SetVersion(1)
		finalChildLink, err := finalChildLinkBuilder.Save(ctx)
		if err != nil {
			return err
		}

		childBeforeReassignMap := map[string]interface{}{
			"schema_version": 1,
			"link_id":        initialChildLink.ID,
			"link_version":   initialChildLink.Version,
			"master_bill_id": s.locked.activeLink.MasterBillID,
			"master_no":      s.locked.masterBills[s.locked.activeLink.MasterBillID].MasterNo,
		}
		childAfterReassignMap := map[string]interface{}{
			"schema_version": 1,
			"link_id":        finalChildLink.ID,
			"link_version":   finalChildLink.Version,
			"master_bill_id": finalMblID,
			"master_no":      s.locked.masterBills[finalMblID].MasterNo,
		}
		childBeforeBytes, err := json.Marshal(childBeforeReassignMap)
		if err != nil {
			return err
		}
		childAfterBytes, err := json.Marshal(childAfterReassignMap)
		if err != nil {
			return err
		}

		reassignEvtID := uuid.Must(uuid.NewV7())
		reassignEvt, err := s.client.SeaOrderReassignmentEvent.Create().
			SetID(reassignEvtID).
			SetOrganizationID(s.organizationID).
			SetOrderID(newOrder.ID).
			SetOrderNo(newOrder.OrderNo).
			SetSplitEventID(s.splitEventID).
			SetIdempotencyKey(s.input.IdempotencyKey + ":reassign:" + res.ClientResultKey).
			SetRequestFingerprint(s.input.RequestFingerprint).
			SetPreviousMasterBillID(s.locked.activeLink.MasterBillID).
			SetTargetMasterBillID(finalMblID).
			SetPreviousTransportExecutionID(s.locked.activeLink.TransportExecutionID).
			SetTargetTransportExecutionID(finalTEID).
			SetPreviousLinkID(initialChildLink.ID). // 必须属于该结果订单!
			SetTargetLinkID(finalChildLink.ID).
			SetPreviousLinkVersion(initialChildLink.Version).
			SetTargetLinkVersion(1).
			SetReason("部分拆票新票改配").
			SetResponsibilityType(seaorderreassignmenteventent.ResponsibilityTypeOWN_COMPANY).
			SetBeforeSnapshot(childBeforeBytes).
			SetAfterSnapshot(childAfterBytes).
			SetCreatedBy(s.actorID).
			SetConfirmedByParty(s.input.Confirmation.ConfirmedByParty).
			SetConfirmedAt(s.input.Confirmation.ConfirmedAt).
			SetConfirmationNote(s.input.Confirmation.ConfirmationNote).
			SetNillableConfirmationAttachmentID(s.input.Confirmation.ConfirmationAttachmentID).
			Save(ctx)
		if err != nil {
			return err
		}
		s.reassignmentEventIDs = append(s.reassignmentEventIDs, reassignEvt.ID)

		// 更新新订单权威航程投影
		targetTE := s.locked.voyages[finalTEID]
		updatedChild, err := s.updateOrderVoyage(ctx, newOrder.ID, targetTE)
		if err != nil {
			return err
		}
		// 新票的费用克隆自来源订单（取汇率日以来源日期为准）；与来源取汇率日不同时需联动。
		if orderRateDayChanged(s.sourceOrder, updatedChild) {
			s.rateRefreshOrderIDs = append(s.rateRefreshOrderIDs, updatedChild.ID)
		}
	}
	s.results.finalMasterBillIDs[res.ClientResultKey] = finalMblID
	return nil
}
