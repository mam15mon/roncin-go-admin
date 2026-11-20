package data

import (
	"context"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"

	orderent "github.com/roncin/roncin-go-admin/server/internal/data/ent/order"
)

// lockBillEconomicOrders 在账单写入前按主键顺序锁定来源订单。
func lockBillEconomicOrders(ctx context.Context, client *ent.Client, organizationIDs, seedIDs []uuid.UUID) error {
	seeds, err := client.Order.Query().Where(orderent.IDIn(seedIDs...), orderent.OrganizationIDIn(organizationIDs...)).All(ctx)
	if err != nil {
		return err
	}
	if len(seeds) != len(uniqueSortedUUIDs(seedIDs)) {
		return biz.ErrFinanceBillFeeInvalid
	}
	ids := uniqueSortedUUIDs(seedIDs)
	_, err = client.Order.Query().Where(orderent.IDIn(ids...), orderent.OrganizationIDIn(organizationIDs...)).Order(orderent.ByID()).ForUpdate().All(ctx)
	if err != nil {
		return err
	}
	return nil
}
