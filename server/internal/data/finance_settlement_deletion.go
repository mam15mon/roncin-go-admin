package data

import (
	"context"
	"slices"
	"strings"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	billent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financebill"
	nettingAllocation "github.com/roncin/roncin-go-admin/server/internal/data/ent/financenettingallocation"
	ver "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeverification"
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
		recordLatestFinanceSettlement(latest, event.BillID, event, label)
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

func recordLatestFinanceSettlement(latest map[uuid.UUID]financeSettlementHead, id uuid.UUID, event biz.FinanceSettlementEvent, label string) {
	current, exists := latest[id]
	if !exists || biz.CompareFinanceSettlementEvents(current.event, event) < 0 {
		latest[id] = financeSettlementHead{event: event, label: label}
	}
}

type verificationSettlementHeads struct {
	bills, cashflows map[uuid.UUID]financeSettlementHead
}

func loadVerificationSettlementHeads(ctx context.Context, client *ent.Client, bills, cashflows []uuid.UUID) (verificationSettlementHeads, error) {
	latest, err := latestFinanceSettlementsOnBills(ctx, client, bills)
	if err != nil {
		return verificationSettlementHeads{}, err
	}
	heads := verificationSettlementHeads{bills: latest, cashflows: make(map[uuid.UUID]financeSettlementHead, len(cashflows))}
	if len(cashflows) == 0 {
		return heads, nil
	}
	rows, err := client.FinanceVerification.Query().Where(ver.HasAllocationsWith(verificationAllocation.CashflowIDIn(cashflows...))).
		WithAllocations(func(q *ent.FinanceVerificationAllocationQuery) {
			q.Where(verificationAllocation.CashflowIDIn(cashflows...))
		}).All(ctx)
	if err != nil {
		return verificationSettlementHeads{}, err
	}
	for _, parent := range rows {
		event := biz.FinanceSettlementEvent{SourceType: "VERIFICATION", SourceID: parent.ID, EffectiveAt: parent.CreatedAt}
		for _, row := range parent.Edges.Allocations {
			recordLatestFinanceSettlement(heads.cashflows, row.CashflowID, event, "核销 "+parent.VerificationNo)
		}
	}
	return heads, nil
}

func (h verificationSettlementHeads) blockers(bills, cashflows []uuid.UUID, current biz.FinanceSettlementEvent) []string {
	blockers := append(financeSettlementBlockers(h.bills, bills, current), financeSettlementBlockers(h.cashflows, cashflows, current)...)
	slices.Sort(blockers)
	return slices.Compact(blockers)
}

// 调用方已按主键锁定账单，版本与分摊事实在同一事务内一起提交。
func advanceSettlementBillVersions(ctx context.Context, client *ent.Client, org uuid.UUID, billIDs []uuid.UUID) error {
	count, err := client.FinanceBill.Update().Where(billent.OrganizationIDEQ(org), billent.IDIn(billIDs...)).AddVersion(1).Save(ctx)
	if err != nil {
		return err
	}
	if count != len(billIDs) {
		return biz.ErrFinanceBillNotFound
	}
	return nil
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
