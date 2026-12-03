package data

import (
	"context"
	"testing"
)

func TestOrderMilestoneRetirementColdStartPostgres(t *testing.T) {
	data, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	assertMilestoneRetiredSchema(t, data)
}

func assertMilestoneRetiredSchema(t *testing.T, data *Data) {
	t.Helper()
	var count int
	if err := data.sqlDB.QueryRowContext(context.Background(), `SELECT count(*) FROM pg_class WHERE relnamespace=current_schema()::regnamespace AND relname IN ('order_milestones','ordermilestone_updated_at','ordermilestone_order_id_type','ordermilestone_order_id_occurred_at')`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("退役表或索引仍存在: count=%d err=%v", count, err)
	}
}
