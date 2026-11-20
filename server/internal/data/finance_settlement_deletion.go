package data

import (
	"context"
	"slices"
	"strings"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	nettingAllocation "github.com/roncin/roncin-go-admin/server/internal/data/ent/financenettingallocation"
	verificationAllocation "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeverificationallocation"
)

type financeSettlementHead struct {
	event biz.FinanceSettlementEvent
	label string
}

// latestFinanceSettlementsOnBills 批量读取每张账单上最后生效的结算，用于列表投影和写入复核。
func latestFinanceSettlementsOnBills(ctx context.Context, client *ent.Client, billIDs []uuid.UUID) (map[uuid.UUID]financeSettlementHead, error) {
	latest := make(map[uuid.UUID]financeSettlementHead, len(billIDs))
	if len(billIDs) == 0 {
		return latest, nil
	}
	add := func(event biz.FinanceSettlementEvent, label string) {
		current, exists := latest[event.BillID]
		if !exists || biz.CompareFinanceSettlementEvents(current.event, event) < 0 {
			latest[event.BillID] = financeSettlementHead{event: event, label: label}
		}
	}
	verifications, err := client.FinanceVerificationAllocation.Query().Where(
		verificationAllocation.BillIDIn(billIDs...),
	).WithVerification().All(ctx)
	if err != nil {
		return nil, err
	}
	for _, row := range verifications {
		parent, err := row.Edges.VerificationOrErr()
		if err != nil {
			return nil, err
		}
		add(biz.FinanceSettlementEvent{
			BillID: row.BillID, AllocationID: row.ID, SourceType: "VERIFICATION", SourceID: parent.ID, EffectiveAt: parent.CreatedAt,
		}, "核销 "+parent.VerificationNo)
	}
	nettings, err := client.FinanceNettingAllocation.Query().Where(
		nettingAllocation.BillIDIn(billIDs...),
	).WithNetting().All(ctx)
	if err != nil {
		return nil, err
	}
	for _, row := range nettings {
		parent, err := row.Edges.NettingOrErr()
		if err != nil {
			return nil, err
		}
		add(biz.FinanceSettlementEvent{
			BillID: row.BillID, AllocationID: row.ID, SourceType: "NETTING", SourceID: parent.ID, EffectiveAt: parent.EffectiveAt,
		}, "对冲 "+parent.NettingNo)
	}
	return latest, nil
}

func laterFinanceSettlementBlockers(ctx context.Context, client *ent.Client, billIDs []uuid.UUID, current biz.FinanceSettlementEvent) ([]string, error) {
	latest, err := latestFinanceSettlementsOnBills(ctx, client, billIDs)
	if err != nil {
		return nil, err
	}
	return financeSettlementBlockers(latest, billIDs, current), nil
}

func financeSettlementBlockers(latest map[uuid.UUID]financeSettlementHead, billIDs []uuid.UUID, current biz.FinanceSettlementEvent) []string {
	var blockers []string
	for _, billID := range billIDs {
		head, exists := latest[billID]
		if !exists || (head.event.SourceType == current.SourceType && head.event.SourceID == current.SourceID) {
			continue
		}
		if biz.CompareFinanceSettlementEvents(head.event, current) > 0 && !slices.Contains(blockers, head.label) {
			blockers = append(blockers, head.label)
		}
	}
	slices.Sort(blockers)
	return blockers
}

func financeSettlementDeletionReason(blockers []string) string {
	if len(blockers) == 0 {
		return ""
	}
	return "请先删除更晚的" + strings.Join(blockers, "、")
}
