package data

import (
	"context"
	"testing"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
)

func TestBusinessTagRetirementColdStartPostgres(t *testing.T) {
	data, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	assertBusinessTagsRetired(t, data)
}

func assertBusinessTagsRetired(t *testing.T, data *Data) {
	t.Helper()
	for _, table := range []string{"enterprise_tag_groups", "enterprise_tags", "order_enterprise_tags", "order_fee_enterprise_tags", "finance_bill_enterprise_tags"} {
		var exists bool
		if err := data.sqlDB.QueryRowContext(context.Background(), `SELECT to_regclass(current_schema()||'.'||$1) IS NOT NULL`, table).Scan(&exists); err != nil || exists {
			t.Fatalf("退役表 %s 仍存在: %v", table, err)
		}
	}
	var count int
	if err := data.sqlDB.QueryRowContext(context.Background(), `SELECT count(*) FROM enterprise_resources WHERE resource_type='TAG'`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("标签资源未清理: count=%d err=%v", count, err)
	}
	if err := data.sqlDB.QueryRowContext(context.Background(), `SELECT count(*) FROM enterprise_resource_partners WHERE resource_type='TAG'`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("标签客商关联未清理: count=%d err=%v", count, err)
	}
}

// 编译期持续保证标签退役不改变保留的企业资源接口实现。
var _ biz.EnterpriseResourceRepo = (*enterpriseResourceRepo)(nil)
