package data

import "testing"

func TestFinanceBillBatchColdStartPostgres(t *testing.T) {
	data, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	ctx := t.Context()
	var removedColumns int
	if err := data.sqlDB.QueryRowContext(ctx, `SELECT count(*) FROM information_schema.columns
		WHERE table_schema = current_schema() AND table_name = 'finance_bill_batches'
		AND column_name IN ('fee_count','bill_count','total_base_amount','base_currency')`).Scan(&removedColumns); err != nil || removedColumns != 0 {
		t.Fatalf("旧汇总列应全部删除: count=%d err=%v", removedColumns, err)
	}
}
