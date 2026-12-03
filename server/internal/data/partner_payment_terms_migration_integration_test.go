package data

import (
	"context"
	"testing"
)

func TestPartnerPaymentTermsMigrationEmptyChainPostgres(t *testing.T) {
	d, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	if count, err := d.db.PartnerSettlementRule.Query().Count(context.Background()); err != nil || count != 0 {
		t.Fatalf("空库完整迁移链应成功: %d %v", count, err)
	}
}
