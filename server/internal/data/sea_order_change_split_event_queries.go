package data

import (
	"context"

	"github.com/google/uuid"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	seaorderreassignmenteventent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seaorderreassignmentevent"
	seaorderspliteventent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seaordersplitevent"
	seaordersplitresultent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seaordersplitresult"
)

func (r *seaOrderChangeRepo) GetSplitEventByIdempotencyKey(ctx context.Context, organizationID uuid.UUID, idempotencyKey string) (*biz.SeaOrderSplitEvent, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	existingEvent, err := client.SeaOrderSplitEvent.Query().
		Where(
			seaorderspliteventent.OrganizationIDEQ(organizationID),
			seaorderspliteventent.IdempotencyKeyEQ(idempotencyKey),
		).
		WithResults().
		Only(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, nil
		}
		return nil, err
	}
	res := &biz.SeaOrderSplitEvent{
		ID:                  existingEvent.ID,
		CreatedAt:           existingEvent.CreatedAt,
		OrganizationID:      existingEvent.OrganizationID,
		SourceOrderID:       existingEvent.SourceOrderID,
		SourceOrderNo:       existingEvent.SourceOrderNo,
		IdempotencyKey:      existingEvent.IdempotencyKey,
		RequestFingerprint:  existingEvent.RequestFingerprint,
		Note:                existingEvent.Note,
		SourceOrderVersion:  existingEvent.SourceOrderVersion,
		SourceLinkID:        existingEvent.SourceLinkID,
		SourceLinkVersion:   existingEvent.SourceLinkVersion,
		SourceAllocationVer: existingEvent.SourceAllocationVersion,
		BeforeSnapshot:      existingEvent.BeforeSnapshot,
		CreatedBy:           existingEvent.CreatedBy,
	}
	for _, resItem := range existingEvent.Edges.Results {
		res.Results = append(res.Results, &biz.SeaOrderSplitResult{
			ID:                  resItem.ID,
			CreatedAt:           resItem.CreatedAt,
			SplitEventID:        resItem.SplitEventID,
			OrganizationID:      resItem.OrganizationID,
			OrderID:             resItem.OrderID,
			OrderNo:             resItem.OrderNo,
			ResultRole:          string(resItem.ResultRole),
			Sequence:            resItem.Sequence,
			ClientResultKey:     resItem.ClientResultKey,
			InitialMasterBillID: resItem.InitialMasterBillID,
			FinalMasterBillID:   resItem.FinalMasterBillID,
			ResultSnapshot:      resItem.ResultSnapshot,
		})
	}
	return res, nil
}

func (r *seaOrderChangeRepo) GetSplitEvent(ctx context.Context, organizationID, orderID, eventID uuid.UUID) (*biz.SeaOrderSplitEvent, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	ev, err := client.SeaOrderSplitEvent.Query().
		Where(
			seaorderspliteventent.IDEQ(eventID),
			seaorderspliteventent.OrganizationIDEQ(organizationID),
			seaorderspliteventent.Or(
				seaorderspliteventent.SourceOrderIDEQ(orderID),
				seaorderspliteventent.HasResultsWith(seaordersplitresultent.OrderIDEQ(orderID)),
			),
		).
		WithResults().
		Only(ctx)
	if err != nil {
		if ent.IsNotFound(err) {
			return nil, biz.ErrSeaOrderSplitInvalidArgument
		}
		return nil, err
	}
	bizResults := make([]*biz.SeaOrderSplitResult, 0, len(ev.Edges.Results))
	for _, res := range ev.Edges.Results {
		bizResults = append(bizResults, &biz.SeaOrderSplitResult{
			ID:                  res.ID,
			CreatedAt:           res.CreatedAt,
			SplitEventID:        res.SplitEventID,
			OrganizationID:      res.OrganizationID,
			OrderID:             res.OrderID,
			OrderNo:             res.OrderNo,
			ResultRole:          string(res.ResultRole),
			Sequence:            res.Sequence,
			ClientResultKey:     res.ClientResultKey,
			InitialMasterBillID: res.InitialMasterBillID,
			FinalMasterBillID:   res.FinalMasterBillID,
			ResultSnapshot:      res.ResultSnapshot,
		})
	}
	reasEvents, err := client.SeaOrderReassignmentEvent.Query().
		Where(seaorderreassignmenteventent.SplitEventIDEQ(ev.ID)).
		Select(seaorderreassignmenteventent.FieldID).
		All(ctx)
	if err != nil {
		return nil, err
	}
	reasIDs := make([]uuid.UUID, 0, len(reasEvents))
	for _, re := range reasEvents {
		reasIDs = append(reasIDs, re.ID)
	}
	return &biz.SeaOrderSplitEvent{
		ID:                   ev.ID,
		CreatedAt:            ev.CreatedAt,
		OrganizationID:       ev.OrganizationID,
		SourceOrderID:        ev.SourceOrderID,
		SourceOrderNo:        ev.SourceOrderNo,
		IdempotencyKey:       ev.IdempotencyKey,
		RequestFingerprint:   ev.RequestFingerprint,
		Note:                 ev.Note,
		SourceOrderVersion:   ev.SourceOrderVersion,
		SourceLinkID:         ev.SourceLinkID,
		SourceLinkVersion:    ev.SourceLinkVersion,
		SourceAllocationVer:  ev.SourceAllocationVersion,
		BeforeSnapshot:       ev.BeforeSnapshot,
		ConservationSnapshot: ev.ConservationSnapshot,
		CreatedBy:            ev.CreatedBy,
		Results:              bizResults,
		ReassignmentEventIDs: reasIDs,
	}, nil
}
