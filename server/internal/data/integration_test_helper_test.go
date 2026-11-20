package data

import (
	"context"
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"

	"github.com/roncin/roncin-go-admin/server/internal/conf"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	"github.com/roncin/roncin-go-admin/server/internal/platform/migration"
)

func getIntegrationData(t *testing.T) (*Data, func()) {
	t.Helper()
	return getIntegrationDataBeforeMigration(t, "")
}

// getIntegrationDataBeforeMigration 通过正式 SQL 前缀构造历史前态；空版本表示最新态。
// 不删除现行约束来强塞旧夹具，也不依赖 Ent 运行期建表。
func getIntegrationDataBeforeMigration(t *testing.T, beforeVersion string) (*Data, func()) {
	t.Helper()
	source := os.Getenv("RONCIN_INTEGRATION_DATABASE_SOURCE")
	if source == "" {
		t.Skip("未配置专用 RONCIN_INTEGRATION_DATABASE_SOURCE")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	adminDB, err := sql.Open("pgx", source)
	if err != nil {
		t.Fatalf("打开 PostgreSQL 集成测试数据库失败: %v", err)
	}
	if err := adminDB.PingContext(ctx); err != nil {
		_ = adminDB.Close()
		t.Fatalf("连接 PostgreSQL 集成测试数据库失败: %v", err)
	}
	// pg_trgm 必须安装在 public：迁移中的 CREATE EXTENSION IF NOT EXISTS 在多个隔离
	// Schema 并存时会因扩展已存在而跳过，若 opclass 落在某个隔离 Schema 内会导致
	// 后续 Schema 的 trgm 索引创建失败。失败时回退为各 Schema 内自行安装。
	if _, err := adminDB.ExecContext(ctx, `CREATE EXTENSION IF NOT EXISTS "pg_trgm" SCHEMA public`); err != nil {
		t.Logf("在 public 安装 pg_trgm 失败（将由迁移在隔离 Schema 内安装）: %v", err)
	}

	schemaName := "roncin_test_iso_" + fmt.Sprintf("%x", uuid.New())
	quotedSchema := `"` + schemaName + `"`
	if _, err := adminDB.ExecContext(ctx, "CREATE SCHEMA "+quotedSchema); err != nil {
		_ = adminDB.Close()
		t.Fatalf("创建隔离测试 Schema 失败: %v", err)
	}
	t.Cleanup(func() {
		cleanupCtx, cleanupCancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cleanupCancel()
		if _, err := adminDB.ExecContext(cleanupCtx, "DROP SCHEMA "+quotedSchema+" CASCADE"); err != nil {
			t.Errorf("删除隔离测试 Schema 失败: %v", err)
		}
		_ = adminDB.Close()
	})

	pgxConfig, err := pgx.ParseConfig(source)
	if err != nil {
		t.Fatalf("解析 PostgreSQL 集成测试连接串失败: %v", err)
	}
	pgxConfig.RuntimeParams["search_path"] = schemaName + ",public"
	isolatedSource := stdlib.RegisterConnConfig(pgxConfig)
	t.Cleanup(func() {
		stdlib.UnregisterConnConfig(isolatedSource)
	})
	migrationDB, err := sql.Open("pgx", isolatedSource)
	if err != nil {
		t.Fatalf("打开隔离迁移连接失败: %v", err)
	}
	migrationDB.SetMaxOpenConns(1)
	if err := migration.Apply(ctx, migrationDB, integrationMigrationDirBefore(t, beforeVersion)); err != nil {
		_ = migrationDB.Close()
		t.Fatalf("在隔离 Schema 执行迁移失败: %v", err)
	}
	if err := migrationDB.Close(); err != nil {
		t.Fatalf("关闭隔离迁移连接失败: %v", err)
	}

	data, cleanup, err := NewData(&conf.Data{Database: &conf.Data_Database{
		Driver:             "postgres",
		Source:             isolatedSource,
		AutoMigrate:        false,
		MaxOpenConnections: 8,
		MaxIdleConnections: 8,
	}}, nil)
	if err != nil {
		t.Fatalf("无法连接集成测试数据库: %v", err)
	}
	return data, cleanup
}

func integrationMigrationDirBefore(t *testing.T, beforeVersion string) string {
	t.Helper()
	source := filepath.Join("..", "..", "migrations")
	if beforeVersion == "" {
		return source
	}
	files, err := filepath.Glob(filepath.Join(source, "*.sql"))
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	for _, file := range files {
		if filepath.Base(file) >= beforeVersion {
			continue
		}
		contents, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, filepath.Base(file)), contents, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

// withTestFinanceBillSettlementAccountSnapshot 为直接创建账单的集成夹具补齐本期必填快照。
// 这些夹具验证其他领域，不借此绕过账单真实创建路径的账户事务校验。
func withTestFinanceBillSettlementAccountSnapshot(create *ent.FinanceBillCreate, accountID uuid.UUID, currency string) *ent.FinanceBillCreate {
	return create.
		SetSettlementAccountID(accountID).
		SetSettlementAccountName("集成测试结算账户").
		SetSettlementAccountHolder("集成测试结算单位").
		SetSettlementBankName("集成测试银行").
		SetSettlementBankAccount("TEST-ACCOUNT").
		SetSettlementAccountCurrency(currency).
		SetSettlementSwiftCode("")
}
