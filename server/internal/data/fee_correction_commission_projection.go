package data

import (
	"context"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	bill "github.com/roncin/roncin-go-admin/server/internal/data/ent/financebill"
	billline "github.com/roncin/roncin-go-admin/server/internal/data/ent/financebillline"
	fee "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfee"
	"github.com/shopspring/decimal"
)

// loadCommissionEconomicProjection 的账务归属只来自统一的行清偿重放。
func loadCommissionEconomicProjection(ctx context.Context, client *ent.Client, orderID uuid.UUID, until time.Time) (*biz.CommissionEconomicOrderProjection, error) {
	raw, err := client.OrderFee.Query().Where(fee.OrderIDEQ(orderID)).WithSettlementParty().WithFinanceBillLines(effectiveBillLineFilter).Order(fee.ByID()).All(ctx)
	if err != nil {
		return nil, err
	}
	all := make([]*biz.OrderFee, 0, len(raw))
	current := make([]*biz.OrderFee, 0, len(raw))
	for _, item := range raw {
		f, err := orderFeeToBiz(item)
		if err != nil {
			return nil, err
		}
		all = append(all, f)
		if biz.IsCurrentFee(f) {
			current = append(current, f)
		}
	}
	bills, err := client.FinanceBill.Query().Where(bill.HasLinesWith(billline.OrderIDEQ(orderID), billline.ActiveEQ(true)), bill.StatusIn(bill.StatusDRAFT, bill.StatusCONFIRMED)).WithLines().Order(bill.ByID()).All(ctx)
	if err != nil {
		return nil, err
	}
	ids := make([]uuid.UUID, 0, len(bills))
	bases := make(map[uuid.UUID]decimal.Decimal)
	for _, b := range bills {
		ids = append(ids, b.ID)
		if b.Purpose != bill.PurposeNORMAL {
			continue
		}
		for _, l := range b.Edges.Lines {
			if !l.Active || l.OrderID != orderID {
				continue
			}
			amount, err := decimalOf(l.BaseCurrencyAmount)
			if err != nil {
				return nil, err
			}
			lineNet, err := decimalOf(l.NetAmount)
			if err != nil {
				return nil, err
			}
			lineTotal, err := decimalOf(l.TotalAmount)
			if err != nil {
				return nil, err
			}
			// 提成基数为不含税本位币：按账单行自身未税/含税比例折算。
			amount = biz.CommissionNetBase(amount, lineNet, lineTotal)
			bases[l.OrderFeeID] = bases[l.OrderFeeID].Add(amount)
		}
	}
	settlements, err := loadFinanceBillLineSettlements(ctx, client, ids)
	if err != nil {
		return nil, err
	}
	// 截止日后的现金退款也留到后续月份，避免提前减少上月已实现回款。
	for _, settlement := range settlements {
		settlement.Contributions = slices.DeleteFunc(settlement.Contributions, func(item biz.FinanceSettlementContribution) bool {
			return !item.EffectiveAt.Before(until)
		})
	}
	return biz.ProjectCommissionEconomics(orderID, all, current, bases, settlements)
}
