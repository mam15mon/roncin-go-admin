package data

import (
	"context"
	"testing"

	"github.com/roncin/roncin-go-admin/server/internal/platform/searchtext"
)

func TestRetireWeComMigrationColdStartPostgres(t *testing.T) {
	data, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	assertRetiredIdentitySchema(t, data)
	ctx := context.Background()
	account, err := data.db.User.Create().SetUsername("cold-start-local").SetDisplayName("冷启动用户").SetDingtalkName("冷启动钉钉姓名").Save(ctx)
	if err != nil {
		t.Fatalf("冷启动 Ent 写入失败: %v", err)
	}
	if account.SearchKeywords != searchtext.Build("冷启动用户", "冷启动钉钉姓名") {
		t.Fatal("当前用户检索 Hook 未按保留字段构建")
	}
	var revisions int
	if err := data.sqlDB.QueryRowContext(ctx, `SELECT count(*) FROM schema_migrations WHERE version='20261203000000_baseline' AND length(checksum)=64`).Scan(&revisions); err != nil || revisions != 1 {
		t.Fatalf("冷启动迁移记录不完整: revisions=%d err=%v", revisions, err)
	}
}

func assertRetiredIdentitySchema(t *testing.T, data *Data) {
	t.Helper()
	ctx := context.Background()
	var count int
	if err := data.sqlDB.QueryRowContext(ctx, `SELECT count(*) FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='users' AND column_name IN ('wecom_userid','wecom_name')`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("退役身份字段仍存在: count=%d err=%v", count, err)
	}
	if err := data.sqlDB.QueryRowContext(ctx, `SELECT count(*) FROM pg_indexes WHERE schemaname=current_schema() AND indexname='users_wecom_userid_key'`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("退役身份索引仍存在: count=%d err=%v", count, err)
	}
}
