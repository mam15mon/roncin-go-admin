package service

import (
	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	v1 "github.com/roncin/roncin-go-admin/server/api/order/v1"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
)

func mapSplitInput(orderIDStr string, note *string, targets []*v1.SeaOrderSplitTargetInput, results []*v1.SeaOrderSplitResultInput, exp *v1.SeaOrderSplitExpectedVersions) (*biz.SeaOrderSplitInput, error) {
	orderID, err := uuid.Parse(orderIDStr)
	if err != nil {
		return nil, biz.ErrSeaOrderSplitInvalidArgument
	}

	targetInputs := make([]*biz.SeaOrderSplitTargetInput, 0, len(targets))
	for _, t := range targets {
		var candID *uuid.UUID
		if t.CandidateId != nil && *t.CandidateId != "" {
			c, err := uuid.Parse(*t.CandidateId)
			if err != nil || c == uuid.Nil {
				return nil, biz.ErrSeaOrderSplitInvalidArgument
			}
			candID = &c
		}
		var shippingLineID *uuid.UUID
		if t.ShippingLineId != nil && *t.ShippingLineId != "" {
			c, err := uuid.Parse(*t.ShippingLineId)
			if err != nil || c == uuid.Nil {
				return nil, biz.ErrSeaOrderSplitInvalidArgument
			}
			shippingLineID = &c
		}
		var origLocID *uuid.UUID
		if t.OriginLocationId != nil && *t.OriginLocationId != "" {
			c, err := uuid.Parse(*t.OriginLocationId)
			if err != nil || c == uuid.Nil {
				return nil, biz.ErrSeaOrderSplitInvalidArgument
			}
			origLocID = &c
		}
		var disLocID *uuid.UUID
		if t.DischargeLocationId != nil && *t.DischargeLocationId != "" {
			c, err := uuid.Parse(*t.DischargeLocationId)
			if err != nil || c == uuid.Nil {
				return nil, biz.ErrSeaOrderSplitInvalidArgument
			}
			disLocID = &c
		}
		var tranLocID *uuid.UUID
		if t.TransitLocationId != nil && *t.TransitLocationId != "" {
			c, err := uuid.Parse(*t.TransitLocationId)
			if err != nil || c == uuid.Nil {
				return nil, biz.ErrSeaOrderSplitInvalidArgument
			}
			tranLocID = &c
		}
		var candTeID *uuid.UUID
		if t.CandidateTeId != nil && *t.CandidateTeId != "" {
			c, err := uuid.Parse(*t.CandidateTeId)
			if err != nil || c == uuid.Nil {
				return nil, biz.ErrSeaOrderSplitInvalidArgument
			}
			candTeID = &c
		}
		targetInputs = append(targetInputs, &biz.SeaOrderSplitTargetInput{
			ClientTargetKey:     t.ClientTargetKey,
			TargetType:          t.TargetType,
			CandidateID:         candID,
			CandidateVersion:    t.CandidateVersion,
			MasterNo:            t.GetMasterNo(),
			ShippingLineID:      shippingLineID,
			VesselName:          t.GetVesselName(),
			VoyageNo:            t.GetVoyageNo(),
			ETD:                 t.GetEtd(),
			ETA:                 t.GetEta(),
			OriginLocationID:    origLocID,
			DischargeLocationID: disLocID,
			TransitLocationID:   tranLocID,
			CandidateTEID:       candTeID,
			CandidateTEVersion:  t.CandidateTeVersion,
		})
	}

	resultInputs := make([]*biz.SeaOrderSplitResultInput, 0, len(results))
	for _, r := range results {
		var hbInput *biz.SeaOrderSplitHouseBillInput
		if r.HouseBill != nil {
			var pID *uuid.UUID
			if r.HouseBill.IssuerPartnerId != nil && *r.HouseBill.IssuerPartnerId != "" {
				u, err := uuid.Parse(*r.HouseBill.IssuerPartnerId)
				if err != nil || u == uuid.Nil {
					return nil, biz.ErrSeaOrderSplitInvalidArgument
				}
				pID = &u
			}
			hbInput = &biz.SeaOrderSplitHouseBillInput{
				HouseNo:         r.HouseBill.HouseNo,
				IssuerSource:    r.HouseBill.IssuerSource,
				IssuerPartnerID: pID,
				Note:            r.HouseBill.Note,
			}
		}

		cargoAllocs := make([]*biz.SeaOrderSplitCargoAllocationInput, 0, len(r.CargoAllocations))
		for _, ca := range r.CargoAllocations {
			cid, err := uuid.Parse(ca.CargoItemId)
			if err != nil || cid == uuid.Nil {
				return nil, biz.ErrSeaOrderSplitInvalidArgument
			}
			gw, err := decimal.NewFromString(ca.GrossWeightKg)
			if err != nil {
				return nil, biz.ErrSeaOrderSplitInvalidArgument
			}
			vol, err := decimal.NewFromString(ca.VolumeCbm)
			if err != nil {
				return nil, biz.ErrSeaOrderSplitInvalidArgument
			}
			cargoAllocs = append(cargoAllocs, &biz.SeaOrderSplitCargoAllocationInput{
				CargoItemID:   cid,
				PackageCount:  ca.PackageCount,
				GrossWeightKg: gw,
				VolumeCbm:     vol,
			})
		}

		containerIDs := make([]uuid.UUID, 0, len(r.ContainerIds))
		for _, cid := range r.ContainerIds {
			u, err := uuid.Parse(cid)
			if err != nil || u == uuid.Nil {
				return nil, biz.ErrSeaOrderSplitInvalidArgument
			}
			containerIDs = append(containerIDs, u)
		}

		sharedAllocs := make([]*biz.SeaOrderSplitSharedContainerAllocationInput, 0, len(r.SharedContainerAllocations))
		for _, sc := range r.SharedContainerAllocations {
			aid, err := uuid.Parse(sc.AllocationId)
			if err != nil || aid == uuid.Nil {
				return nil, biz.ErrSeaOrderSplitInvalidArgument
			}
			gw, err := decimal.NewFromString(sc.GrossWeightKg)
			if err != nil {
				return nil, biz.ErrSeaOrderSplitInvalidArgument
			}
			vol, err := decimal.NewFromString(sc.VolumeCbm)
			if err != nil {
				return nil, biz.ErrSeaOrderSplitInvalidArgument
			}
			sharedAllocs = append(sharedAllocs, &biz.SeaOrderSplitSharedContainerAllocationInput{
				AllocationID:  aid,
				PackageCount:  sc.PackageCount,
				GrossWeightKg: gw,
				VolumeCbm:     vol,
			})
		}

		feeIDs := make([]uuid.UUID, 0, len(r.DraftFeeIds))
		for _, fid := range r.DraftFeeIds {
			u, err := uuid.Parse(fid)
			if err != nil || u == uuid.Nil {
				return nil, biz.ErrSeaOrderSplitInvalidArgument
			}
			feeIDs = append(feeIDs, u)
		}
		attIDs := make([]uuid.UUID, 0, len(r.AttachmentReferenceIds))
		for _, aid := range r.AttachmentReferenceIds {
			u, err := uuid.Parse(aid)
			if err != nil || u == uuid.Nil {
				return nil, biz.ErrSeaOrderSplitInvalidArgument
			}
			attIDs = append(attIDs, u)
		}
		resultInputs = append(resultInputs, &biz.SeaOrderSplitResultInput{
			ClientResultKey:            r.ClientResultKey,
			ResultRole:                 r.ResultRole,
			ClientTargetKey:            r.ClientTargetKey,
			DraftFeeIDs:                feeIDs,
			AttachmentReferenceIDs:     attIDs,
			InternalReferenceNo:        r.InternalReferenceNo,
			BookingNotes:               r.BookingNotes,
			AllocationNotes:            r.AllocationNotes,
			OperationNotes:             r.OperationNotes,
			HouseBill:                  hbInput,
			CargoAllocations:           cargoAllocs,
			ContainerIDs:               containerIDs,
			SharedContainerAllocations: sharedAllocs,
		})
	}

	var expectedVersions *biz.SeaOrderSplitExpectedVersions
	if exp != nil {
		ciVers := make(map[uuid.UUID]uint64, len(exp.CargoItemVersions))
		for k, v := range exp.CargoItemVersions {
			u, err := uuid.Parse(k)
			if err != nil || u == uuid.Nil {
				return nil, biz.ErrSeaOrderSplitInvalidArgument
			}
			ciVers[u] = v
		}
		cVers := make(map[uuid.UUID]uint64, len(exp.ContainerVersions))
		for k, v := range exp.ContainerVersions {
			u, err := uuid.Parse(k)
			if err != nil || u == uuid.Nil {
				return nil, biz.ErrSeaOrderSplitInvalidArgument
			}
			cVers[u] = v
		}
		fVers := make(map[uuid.UUID]uint64, len(exp.FeeVersions))
		for k, v := range exp.FeeVersions {
			u, err := uuid.Parse(k)
			if err != nil || u == uuid.Nil {
				return nil, biz.ErrSeaOrderSplitInvalidArgument
			}
			fVers[u] = v
		}
		candVers := make(map[uuid.UUID]uint64, len(exp.CandidateMblVersions))
		for k, v := range exp.CandidateMblVersions {
			u, err := uuid.Parse(k)
			if err != nil || u == uuid.Nil {
				return nil, biz.ErrSeaOrderSplitInvalidArgument
			}
			candVers[u] = v
		}

		candTeVers := make(map[uuid.UUID]uint64, len(exp.CandidateTeVersions))
		for k, v := range exp.CandidateTeVersions {
			u, err := uuid.Parse(k)
			if err != nil || u == uuid.Nil {
				return nil, biz.ErrSeaOrderSplitInvalidArgument
			}
			candTeVers[u] = v
		}

		scVers := make(map[uuid.UUID]uint64, len(exp.SharedContainerVersions))
		for k, v := range exp.SharedContainerVersions {
			u, err := uuid.Parse(k)
			if err != nil || u == uuid.Nil {
				return nil, biz.ErrSeaOrderSplitInvalidArgument
			}
			scVers[u] = v
		}

		attFp := ""
		if exp.AttachmentReferenceFingerprint != nil {
			attFp = *exp.AttachmentReferenceFingerprint
		}

		expectedVersions = &biz.SeaOrderSplitExpectedVersions{
			OrderVersion:                   exp.OrderVersion,
			LinkVersion:                    exp.LinkVersion,
			CurrentHBLVersion:              exp.CurrentHblVersion,
			CargoItemVersions:              ciVers,
			ContainerVersions:              cVers,
			FeeVersions:                    fVers,
			CandidateMBLVersions:           candVers,
			AttachmentReferenceFingerprint: attFp,
			CandidateTEVersions:            candTeVers,
			SharedContainerVersions:        scVers,
		}
	}

	return &biz.SeaOrderSplitInput{
		OrderID:          orderID,
		Note:             note,
		Targets:          targetInputs,
		Results:          resultInputs,
		ExpectedVersions: expectedVersions,
	}, nil
}

func mapSplitPreviewToAPI(preview *biz.SeaOrderSplitPreview) *v1.SeaOrderSplitPreviewData {
	validationErrors := make([]*v1.SeaOrderSplitValidationError, 0, len(preview.ValidationErrors))
	for _, ve := range preview.ValidationErrors {
		validationErrors = append(validationErrors, &v1.SeaOrderSplitValidationError{
			Reason:          ve.Reason,
			Message:         ve.Message,
			Field:           ve.Field,
			ClientResultKey: ve.ClientResultKey,
			HouseBillId:     ve.HouseBillID,
			ContainerId:     ve.ContainerID,
			CargoItemId:     ve.CargoItemID,
			FeeId:           ve.FeeID,
			BaselineValue:   ve.BaselineValue,
			AllocatedValue:  ve.AllocatedValue,
			DiffValue:       ve.DiffValue,
		})
	}

	results := make([]*v1.SeaOrderSplitPreviewResultItem, 0, len(preview.Results))
	for _, r := range preview.Results {
		plans := make([]*v1.SeaOrderSplitContainerPlanItem, 0, len(r.ContainerPlans))
		for _, cp := range r.ContainerPlans {
			plans = append(plans, &v1.SeaOrderSplitContainerPlanItem{
				ContainerSpecId:   cp.ContainerSpecID.String(),
				ContainerSpecName: cp.ContainerSpecName,
				Quantity:          cp.Quantity,
			})
		}
		results = append(results, &v1.SeaOrderSplitPreviewResultItem{
			ClientResultKey:     r.ClientResultKey,
			ResultRole:          r.ResultRole,
			ClientTargetKey:     r.ClientTargetKey,
			PackageCount:        r.PackageCount,
			GrossWeightKg:       biz.FormatDecimal3(r.GrossWeightKg),
			VolumeCbm:           biz.FormatDecimal6(r.VolumeCbm),
			ContainerCount:      r.ContainerCount,
			HouseBillCount:      r.HouseBillCount,
			FeeCount:            r.FeeCount,
			AttachmentCount:     r.AttachmentCount,
			ContainerPlans:      plans,
			InternalReferenceNo: r.InternalReferenceNo,
			BookingNotes:        r.BookingNotes,
			AllocationNotes:     r.AllocationNotes,
			OperationNotes:      r.OperationNotes,
			HouseNo:             r.HouseNo,
		})
	}

	return &v1.SeaOrderSplitPreviewData{
		IsValid:            preview.IsValid,
		ConservationPassed: preview.ConservationPassed,
		ValidationErrors:   validationErrors,
		Baseline:           mapSummaryToAPI(&preview.Baseline),
		Allocated:          mapSummaryToAPI(&preview.Allocated),
		Remaining:          mapSummaryToAPI(&preview.Remaining),
		Results:            results,
	}
}

func mapSummaryToAPI(s *biz.SeaOrderSplitQuantitySummary) *v1.SeaOrderSplitQuantitySummary {
	return &v1.SeaOrderSplitQuantitySummary{
		PackageCount:   s.PackageCount,
		GrossWeightKg:  biz.FormatDecimal3(s.GrossWeightKg),
		VolumeCbm:      biz.FormatDecimal6(s.VolumeCbm),
		ContainerCount: s.ContainerCount,
		HouseBillCount: s.HouseBillCount,
		FeeCount:       s.FeeCount,
	}
}

func mapMblSummaryToAPI(mb *biz.SeaMasterBillSummary) *v1.SeaOrderSplitMasterBillSummary {
	if mb == nil {
		return nil
	}
	origLoc := ""
	if mb.OriginLocationID != nil {
		origLoc = mb.OriginLocationID.String()
	}
	disLoc := ""
	if mb.DischargeLocationID != nil {
		disLoc = mb.DischargeLocationID.String()
	}
	tranLoc := ""
	if mb.TransitLocationID != nil {
		tranLoc = mb.TransitLocationID.String()
	}
	return &v1.SeaOrderSplitMasterBillSummary{
		Id:                        mb.MasterBillID.String(),
		MasterNo:                  mb.MasterNo,
		ShippingLineId:            mb.ShippingLineID.String(),
		ShippingLineName:          mb.ShippingLineName,
		VesselName:                mb.VesselName,
		VoyageNo:                  mb.VoyageNo,
		Etd:                       mb.ETD,
		Eta:                       mb.ETA,
		Version:                   mb.Version,
		OriginLocationId:          origLoc,
		OriginLocationName:        mb.OriginLocationName,
		DischargeLocationId:       disLoc,
		DischargeLocationName:     mb.DischargeLocationName,
		TransitLocationId:         tranLoc,
		TransitLocationName:       mb.TransitLocationName,
		TransportExecutionId:      mb.TransportExecutionID.String(),
		TransportExecutionVersion: mb.TransportExecutionVersion,
	}
}
