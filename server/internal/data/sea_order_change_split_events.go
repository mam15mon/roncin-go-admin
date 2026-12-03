package data

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/google/uuid"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	ordercontainerrequestent "github.com/roncin/roncin-go-admin/server/internal/data/ent/ordercontainerrequest"
	seaordersplitresultent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seaordersplitresult"
)

func replaySeaOrderSplit(existingEvent *ent.SeaOrderSplitEvent) *biz.SeaOrderSplitEvent {
	res := &biz.SeaOrderSplitEvent{
		ID:                 existingEvent.ID,
		CreatedAt:          existingEvent.CreatedAt,
		OrganizationID:     existingEvent.OrganizationID,
		SourceOrderID:      existingEvent.SourceOrderID,
		SourceOrderNo:      existingEvent.SourceOrderNo,
		IdempotencyKey:     existingEvent.IdempotencyKey,
		RequestFingerprint: existingEvent.RequestFingerprint,
		Note:               existingEvent.Note,
		BeforeSnapshot:     existingEvent.BeforeSnapshot,
		CreatedBy:          existingEvent.CreatedBy,
	}
	for _, r := range existingEvent.Edges.Results {
		res.Results = append(res.Results, &biz.SeaOrderSplitResult{
			ID:                  r.ID,
			CreatedAt:           r.CreatedAt,
			SplitEventID:        r.SplitEventID,
			OrganizationID:      r.OrganizationID,
			OrderID:             r.OrderID,
			OrderNo:             r.OrderNo,
			ResultRole:          string(r.ResultRole),
			Sequence:            r.Sequence,
			ClientResultKey:     r.ClientResultKey,
			InitialMasterBillID: r.InitialMasterBillID,
			FinalMasterBillID:   r.FinalMasterBillID,
			ResultSnapshot:      r.ResultSnapshot,
		})
	}
	return res
}

func (s *seaOrderSplitExecContext) captureBeforeSnapshot(ctx context.Context) ([]byte, error) {
	// 查询现有箱计划，用于完整 before_snapshot
	existingBeforePlans, err := s.client.OrderContainerRequest.Query().
		Where(ordercontainerrequestent.OrderIDEQ(s.sourceOrder.ID)).
		All(ctx)
	if err != nil {
		return nil, err
	}
	s.beforeContainerPlans = existingBeforePlans
	beforePlanData := make([]map[string]interface{}, 0, len(existingBeforePlans))
	for _, bp := range existingBeforePlans {
		beforePlanData = append(beforePlanData, map[string]interface{}{
			"container_spec_id": bp.ContainerSpecID,
			"quantity":          bp.Quantity,
		})
	}

	beforeHblData := make([]map[string]interface{}, 0, len(s.locked.houseBills))
	for _, h := range s.locked.houseBills {
		beforeHblData = append(beforeHblData, map[string]interface{}{
			"id":       h.ID,
			"house_no": h.HouseNo,
			"status":   h.Status,
			"version":  h.Version,
		})
	}

	beforeCargoData := make([]map[string]interface{}, 0, len(s.locked.cargoItems))
	for _, ci := range s.locked.cargoItems {
		beforeCargoData = append(beforeCargoData, map[string]interface{}{
			"id":              ci.ID,
			"cargo_name":      ci.CargoName,
			"package_count":   ci.PackageCount,
			"gross_weight_kg": ci.GrossWeightKg,
			"volume_cbm":      ci.VolumeCbm,
			"version":         ci.Version,
		})
	}

	beforeContainerData := make([]map[string]interface{}, 0, len(s.locked.containers))
	for _, c := range s.locked.containers {
		beforeContainerData = append(beforeContainerData, map[string]interface{}{
			"id":                c.ID,
			"container_no":      c.ContainerNo,
			"container_spec_id": c.ContainerSpecID,
			"version":           c.Version,
		})
	}

	beforeSharedAllocData := make([]map[string]interface{}, 0, len(s.locked.sharedAllocations))
	for _, sa := range s.locked.sharedAllocations {
		beforeSharedAllocData = append(beforeSharedAllocData, map[string]interface{}{
			"id":                  sa.ID,
			"shared_container_id": sa.SharedContainerID,
			"cargo_item_id":       sa.CargoItemID,
			"package_count":       sa.PackageCount,
			"gross_weight_kg":     sa.GrossWeightKg,
			"volume_cbm":          sa.VolumeCbm,
		})
	}

	beforeFeeData := make([]map[string]interface{}, 0, len(s.locked.fees))
	for _, f := range s.locked.fees {
		beforeFeeData = append(beforeFeeData, map[string]interface{}{
			"id":           f.ID,
			"fee_code":     f.FeeCode,
			"total_amount": f.TotalAmount,
			"currency":     f.Currency,
			"version":      f.Version,
		})
	}

	beforeAttData := make([]map[string]interface{}, 0, len(s.locked.attachments))
	for _, oa := range s.locked.attachments {
		beforeAttData = append(beforeAttData, map[string]interface{}{
			"id":       oa.ID,
			"asset_id": oa.AssetID,
			"doc_type": oa.DocType,
		})
	}

	beforeSnapshotMap := map[string]interface{}{
		"schema_version": 1,
		"order": map[string]interface{}{
			"id":                    s.sourceOrder.ID,
			"order_no":              s.sourceOrder.OrderNo,
			"version":               s.sourceOrder.Version,
			"flow_status":           s.sourceOrder.FlowStatus,
			"customer_id":           s.sourceOrder.CustomerID,
			"customer_reference_no": s.sourceOrder.CustomerReferenceNo,
			"internal_reference_no": s.sourceOrder.InternalReferenceNo,
		},
		"active_link": map[string]interface{}{
			"id":                       s.locked.activeLink.ID,
			"version":                  s.locked.activeLink.Version,
			"cargo_allocation_version": 0,
			"status":                   s.locked.activeLink.Status,
			"master_bill_id":           s.locked.activeLink.MasterBillID,
		},
		"master_bill": map[string]interface{}{
			"id":        s.locked.masterBills[s.locked.activeLink.MasterBillID].ID,
			"master_no": s.locked.masterBills[s.locked.activeLink.MasterBillID].MasterNo,
			"version":   s.locked.masterBills[s.locked.activeLink.MasterBillID].Version,
			"status":    s.locked.masterBills[s.locked.activeLink.MasterBillID].Status,
		},
		"house_bills":                  beforeHblData,
		"cargo_items":                  beforeCargoData,
		"containers":                   beforeContainerData,
		"shared_container_allocations": beforeSharedAllocData,
		"draft_fees":                   beforeFeeData,
		"attachments":                  beforeAttData,
		"container_plans":              beforePlanData,
	}
	return json.Marshal(beforeSnapshotMap)
}

func (s *seaOrderSplitExecContext) createSplitEvent(ctx context.Context) error {
	s.splitEventID = uuid.Must(uuid.NewV7())

	beforeSnapshotBytes, err := s.captureBeforeSnapshot(ctx)
	if err != nil {
		return err
	}

	conservationSnapshotMap := map[string]interface{}{
		"schema_version":                     1,
		"conservation_passed":                true,
		"cargo_items_count":                  len(s.locked.cargoItems),
		"house_bills_count":                  len(s.locked.houseBills),
		"containers_count":                   len(s.locked.containers),
		"shared_container_allocations_count": len(s.locked.sharedAllocations),
		"unbilled_fees_count":                len(s.locked.fees),
	}
	conservationSnapshotBytes, err := json.Marshal(conservationSnapshotMap)
	if err != nil {
		return err
	}

	splitEventBuilder := s.client.SeaOrderSplitEvent.Create().
		SetID(s.splitEventID).
		SetOrganizationID(s.organizationID).
		SetSourceOrderID(s.sourceOrder.ID).
		SetSourceOrderNo(s.sourceOrder.OrderNo).
		SetIdempotencyKey(s.input.IdempotencyKey).
		SetRequestFingerprint(s.input.RequestFingerprint).
		SetSourceOrderVersion(s.sourceOrder.Version).
		SetSourceLinkID(s.locked.activeLink.ID).
		SetSourceLinkVersion(s.locked.activeLink.Version).
		SetSourceAllocationVersion(0).
		SetBeforeSnapshot(beforeSnapshotBytes).
		SetConservationSnapshot(conservationSnapshotBytes).
		SetCreatedBy(s.actorID)
	if s.input.Note != nil {
		splitEventBuilder.SetNote(*s.input.Note)
	}
	savedSplitEvent, err := splitEventBuilder.Save(ctx)
	if err != nil {
		return mapEntConstraint(err, "sea_order_split_event_idempotency_key", biz.ErrSeaOrderSplitIdempotencyConflict)
	}
	s.savedSplitEvent = savedSplitEvent
	return nil
}

func (s *seaOrderSplitExecContext) recordResults(ctx context.Context) (*biz.SeaOrderSplitEvent, error) {
	createdResults := make([]*biz.SeaOrderSplitResult, 0, len(s.input.Results))
	for seqIdx, res := range s.input.Results {
		targetOrderID := s.results.orderIDs[res.ClientResultKey]
		targetOrderNo := s.results.orderNos[res.ClientResultKey]
		finalMblID := s.results.finalMasterBillIDs[res.ClientResultKey]
		cStat := s.results.cargoTotals[res.ClientResultKey]

		var hbSnapshot map[string]interface{}
		if hb := s.results.houseBills[res.ClientResultKey]; hb != nil {
			hbSnapshot = map[string]interface{}{
				"id":       hb.ID,
				"house_no": hb.HouseNo,
				"version":  hb.Version,
			}
		}

		resultSnapshotData := map[string]interface{}{
			"schema_version":            1,
			"order_id":                  targetOrderID,
			"order_no":                  targetOrderNo,
			"client_result_key":         res.ClientResultKey,
			"result_role":               res.ResultRole,
			"client_target_key":         res.ClientTargetKey,
			"package_count":             cStat.pkg,
			"gross_weight_kg":           biz.FormatDecimal3(cStat.weight),
			"volume_cbm":                biz.FormatDecimal6(cStat.vol),
			"house_bill":                hbSnapshot,
			"draft_fee_ids":             res.DraftFeeIDs,
			"attachment_reference_ids":  res.AttachmentReferenceIDs,
			"container_plans":           s.results.containerPlans[res.ClientResultKey],
			"cargo_old_new_id_map":      s.results.cargoIDMaps[res.ClientResultKey],
			"cargo_retained_ids":        s.results.retainedCargoIDs[res.ClientResultKey],
			"allocation_old_new_id_map": s.results.allocationIDMaps[res.ClientResultKey],
			"fee_old_new_id_map":        s.results.feeIDMaps[res.ClientResultKey], // 严格属于该结果
		}
		resultSnapshotBytes, err := json.Marshal(resultSnapshotData)
		if err != nil {
			return nil, err
		}

		splitRes, err := s.client.SeaOrderSplitResult.Create().
			SetID(uuid.Must(uuid.NewV7())).
			SetSplitEventID(s.splitEventID).
			SetOrganizationID(s.organizationID).
			SetOrderID(targetOrderID).
			SetOrderNo(targetOrderNo).
			SetResultRole(seaordersplitresultent.ResultRole(res.ResultRole)).
			SetSequence(seqIdx + 1).
			SetClientResultKey(res.ClientResultKey).
			SetInitialMasterBillID(s.locked.activeLink.MasterBillID).
			SetFinalMasterBillID(finalMblID).
			SetResultSnapshot(resultSnapshotBytes).
			Save(ctx)
		if err != nil {
			return nil, err
		}

		createdResults = append(createdResults, &biz.SeaOrderSplitResult{
			ID:                  splitRes.ID,
			CreatedAt:           splitRes.CreatedAt,
			SplitEventID:        splitRes.SplitEventID,
			OrganizationID:      splitRes.OrganizationID,
			OrderID:             splitRes.OrderID,
			OrderNo:             splitRes.OrderNo,
			ResultRole:          string(splitRes.ResultRole),
			Sequence:            splitRes.Sequence,
			ClientResultKey:     splitRes.ClientResultKey,
			InitialMasterBillID: splitRes.InitialMasterBillID,
			FinalMasterBillID:   splitRes.FinalMasterBillID,
			ResultSnapshot:      splitRes.ResultSnapshot,
		})
	}

	savedSplitEvent := s.savedSplitEvent
	return &biz.SeaOrderSplitEvent{
		ID:                   savedSplitEvent.ID,
		CreatedAt:            savedSplitEvent.CreatedAt,
		OrganizationID:       savedSplitEvent.OrganizationID,
		SourceOrderID:        savedSplitEvent.SourceOrderID,
		SourceOrderNo:        savedSplitEvent.SourceOrderNo,
		IdempotencyKey:       savedSplitEvent.IdempotencyKey,
		RequestFingerprint:   savedSplitEvent.RequestFingerprint,
		Note:                 savedSplitEvent.Note,
		SourceOrderVersion:   savedSplitEvent.SourceOrderVersion,
		SourceLinkID:         savedSplitEvent.SourceLinkID,
		SourceLinkVersion:    savedSplitEvent.SourceLinkVersion,
		SourceAllocationVer:  savedSplitEvent.SourceAllocationVersion,
		BeforeSnapshot:       savedSplitEvent.BeforeSnapshot,
		ConservationSnapshot: savedSplitEvent.ConservationSnapshot,
		CreatedBy:            savedSplitEvent.CreatedBy,
		Results:              createdResults,
		ReassignmentEventIDs: s.reassignmentEventIDs,
	}, nil
}

func (s *seaOrderSplitExecContext) writeSplitAudit(ctx context.Context, audit *biz.AuditEvent, resultCount int) error {
	audit.Details["split_event_id"] = s.splitEventID.String()
	audit.Details["source_order_no"] = s.sourceOrder.OrderNo
	audit.Details["result_count"] = fmt.Sprintf("%d", resultCount)
	return writeAudit(ctx, s.client.AuditLog, audit)
}
