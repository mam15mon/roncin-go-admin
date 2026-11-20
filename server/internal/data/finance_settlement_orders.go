package data

import (
	"context"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	billent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financebill"
	billline "github.com/roncin/roncin-go-admin/server/internal/data/ent/financebillline"
)

// financeSettlementOrderIDs 在取得资金锁之前解析账单涉及的订单。
func financeSettlementOrderIDs(ctx context.Context, client *ent.Client, org uuid.UUID, billIDs []uuid.UUID) ([]uuid.UUID, error) {
	rows, err := client.FinanceBillLine.Query().Where(billline.BillIDIn(billIDs...), billline.ActiveEQ(true), billline.HasBillWith(billent.OrganizationIDEQ(org))).All(ctx)
	if err != nil {
		return nil, err
	}
	ids := make([]uuid.UUID, 0, len(rows))
	for _, l := range rows {
		ids = append(ids, l.OrderID)
	}
	return uniqueSortedUUIDs(ids), nil
}
