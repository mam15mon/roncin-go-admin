package data

import (
	"context"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	billline "github.com/roncin/roncin-go-admin/server/internal/data/ent/financebillline"
	nettingallocation "github.com/roncin/roncin-go-admin/server/internal/data/ent/financenettingallocation"

	verificationallocation "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeverificationallocation"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/order"
)

// loadFinanceBillLineSettlements 与提成共用现存结算事实的完整行分摊。
func loadFinanceBillLineSettlements(ctx context.Context, client *ent.Client, billIDs []uuid.UUID) ([]*biz.FinanceBillLineSettlement, error) {
	if len(billIDs) == 0 {
		return nil, nil
	}
	rawLines, err := client.FinanceBillLine.Query().Where(billline.BillIDIn(billIDs...), billline.ActiveEQ(true)).WithBill().All(ctx)
	if err != nil {
		return nil, err
	}
	lines := make([]biz.FinanceSettlementLine, 0, len(rawLines))
	for _, line := range rawLines {
		amount, err := decimalOf(line.TotalAmount)
		if err != nil {
			return nil, err
		}
		b, err := line.Edges.BillOrErr()
		if err != nil {
			return nil, err
		}
		item := biz.FinanceSettlementLine{BillID: line.BillID, ID: line.ID, FeeID: line.OrderFeeID, Direction: biz.OrderFeeDirection(b.Direction), TotalAmount: amount}
		lines = append(lines, item)
	}
	events := make([]biz.FinanceSettlementEvent, 0)
	verifications, err := client.FinanceVerificationAllocation.Query().Where(verificationallocation.BillIDIn(billIDs...)).WithVerification().All(ctx)
	if err != nil {
		return nil, err
	}
	for _, allocation := range verifications {
		parent, err := allocation.Edges.VerificationOrErr()
		if err != nil {
			return nil, err
		}
		amount, err := decimalOf(allocation.Amount)
		if err != nil {
			return nil, err
		}
		events = append(events, biz.FinanceSettlementEvent{SourceType: "VERIFICATION", SourceID: parent.ID, AllocationID: allocation.ID, BillID: allocation.BillID, Amount: amount, EffectiveAt: parent.CreatedAt})
	}
	nettings, err := client.FinanceNettingAllocation.Query().Where(nettingallocation.BillIDIn(billIDs...)).WithNetting().All(ctx)
	if err != nil {
		return nil, err
	}
	for _, allocation := range nettings {
		parent, err := allocation.Edges.NettingOrErr()
		if err != nil {
			return nil, err
		}
		amount, err := decimalOf(allocation.Amount)
		if err != nil {
			return nil, err
		}
		events = append(events, biz.FinanceSettlementEvent{SourceType: "NETTING", SourceID: parent.ID, AllocationID: allocation.ID, BillID: allocation.BillID, Amount: amount, EffectiveAt: parent.EffectiveAt})
	}
	return biz.ProjectFinanceBillLineSettlements(lines, events)
}

func lockFinanceEconomicOrders(ctx context.Context, client *ent.Client, ids []uuid.UUID) error {
	if len(ids) == 0 {
		return nil
	}
	_, err := client.Order.Query().Where(order.IDIn(ids...)).Order(order.ByID()).ForUpdate().All(ctx)
	return err
}

// validateFinanceEconomicOrderSet 拿齐预读订单锁后再次展开父提成订单集合。
// 等锁期间若新的跨票父单已经提交，应当整体重试，不能在资金父锁后补锁其他订单。
func validateFinanceEconomicOrderSet(ctx context.Context, client *ent.Client, org uuid.UUID, billIDs, lockedOrderIDs []uuid.UUID) error {
	fresh, err := financeSettlementOrderIDs(ctx, client, org, billIDs)
	if err != nil {
		return err
	}
	if len(fresh) != len(lockedOrderIDs) {
		return biz.ErrOrderStatusConflict
	}
	for i, id := range fresh {
		if lockedOrderIDs[i] != id {
			return biz.ErrOrderStatusConflict
		}
	}
	return nil
}
