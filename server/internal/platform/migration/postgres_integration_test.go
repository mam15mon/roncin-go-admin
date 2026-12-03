package migration

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	entmigrate "github.com/roncin/roncin-go-admin/server/internal/data/ent/migrate"

	_ "github.com/jackc/pgx/v5/stdlib"
)

func TestPostgresColdStartMigration(t *testing.T) {
	if os.Getenv("RONCIN_POSTGRES_MIGRATION_TEST") != "1" {
		t.Skip("设置 RONCIN_POSTGRES_MIGRATION_TEST=1 后运行真实 PostgreSQL 迁移测试")
	}
	source := os.Getenv("RONCIN_INTEGRATION_DATABASE_SOURCE")
	if source == "" {
		t.Skip("设置 RONCIN_INTEGRATION_DATABASE_SOURCE 后运行真实 PostgreSQL 迁移测试")
	}

	db, err := sql.Open("pgx", source)
	if err != nil {
		t.Fatalf("打开 PostgreSQL 失败: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	if err := db.PingContext(ctx); err != nil {
		t.Fatalf("连接 PostgreSQL 失败: %v", err)
	}

	schemaName := "roncin_migration_test_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	quotedSchema := `"` + schemaName + `"`
	if _, err := db.ExecContext(ctx, "CREATE SCHEMA "+quotedSchema); err != nil {
		t.Fatalf("创建临时 Schema 失败: %v", err)
	}
	t.Cleanup(func() {
		cleanupCtx, cleanupCancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cleanupCancel()
		if _, err := db.ExecContext(cleanupCtx, "DROP SCHEMA "+quotedSchema+" CASCADE"); err != nil {
			t.Errorf("删除临时 Schema 失败: %v", err)
		}
	})
	// pg_trgm 扩展安装在 public，隔离业务表的同时保留扩展运算符类可见性。
	if _, err := db.ExecContext(ctx, "SET search_path TO "+quotedSchema+", public"); err != nil {
		t.Fatalf("切换临时 Schema 失败: %v", err)
	}

	dir := filepath.Join("..", "..", "..", "migrations")
	if err := Apply(ctx, db, dir); err != nil {
		t.Fatalf("冷启动迁移失败: %v", err)
	}
	seedBefore := coldStartSeedSnapshot(t, ctx, db)
	if err := Apply(ctx, db, dir); err != nil {
		t.Fatalf("重复执行迁移失败: %v", err)
	}
	if seedAfter := coldStartSeedSnapshot(t, ctx, db); seedAfter != seedBefore {
		t.Fatal("重复执行迁移修改了基础种子")
	}
	for _, version := range []string{"20261203000000_baseline", "20261203000001_seed_baseline"} {
		content, err := os.ReadFile(filepath.Join(dir, version+".sql"))
		if err != nil {
			t.Fatal(err)
		}
		var checksum string
		want := fmt.Sprintf("%x", sha256.Sum256(content))
		if err := db.QueryRowContext(ctx, "SELECT checksum FROM schema_migrations WHERE version=$1", version).Scan(&checksum); err != nil || checksum != want {
			t.Errorf("基线迁移 %s 的记录或校验和不符: %v", version, err)
		}
	}
	status, err := StatusFS(ctx, db, os.DirFS(dir))
	if err != nil || !status.Initialized || status.Applied != status.Total || status.Pending != 0 || len(status.MissingLocal)+len(status.ChecksumMismatches) != 0 {
		t.Fatalf("完整执行后迁移状态异常: %+v, %v", status, err)
	}

	t.Run("基础种子", func(t *testing.T) {
		for _, check := range []struct {
			query string
			want  int
		}{
			{"SELECT count(*) FROM currencies", 10},
			{"SELECT count(*) FROM billing_units", 38},
			{"SELECT count(*) FROM master_data_items", 18},
			{"SELECT count(*) FROM fee_setting_templates", 122},
			{"SELECT count(*) FROM permissions", 217},
			{"SELECT count(*) FROM billing_units WHERE code IN ('BL','CONT','SET','DOC') AND quantity_must_be_integer", 4},
			{"SELECT count(*) FROM billing_units WHERE code IN ('CBM','TON','DAY') AND NOT quantity_must_be_integer", 3},
			{`SELECT count(*) FROM fee_setting_templates t LEFT JOIN billing_units u ON u.id=t.billing_unit_id
				LEFT JOIN master_data_items a ON a.id=t.abnormal_case_id AND a.kind='abnormal_case'
				WHERE u.id IS NULL OR (t.abnormal_case_id IS NOT NULL AND a.id IS NULL)`, 0},
			{`SELECT count(*) FROM fee_setting_templates t JOIN billing_units u ON u.id=t.billing_unit_id
				JOIN master_data_items a ON a.id=t.abnormal_case_id
				WHERE t.fee_code='KC' AND t.name_zh='空舱费' AND u.code='BL' AND a.code='ABN-CUSTOMER-CANCEL'`, 1},
		} {
			var count int
			if err := db.QueryRowContext(ctx, check.query).Scan(&count); err != nil || count != check.want {
				t.Errorf("基础种子数量或关联不符: 查询=%q, 实际=%d, 期望=%d, 错误=%v", check.query, count, check.want, err)
			}
		}
	})

	t.Run("后台任务通知触发器", func(t *testing.T) {
		for _, trigger := range []struct{ table, name, columns string }{
			{"background_tasks", "background_tasks_schedule_changed", "kind, status, next_run_at, lease_expires_at"},
			{"ding_talk_approval_inbox_events", "dingtalk_approval_inbox_schedule_changed", "status, next_run_at, processing_expires_at"},
		} {
			var definition string
			err := db.QueryRowContext(ctx, `SELECT pg_get_triggerdef(oid) FROM pg_trigger
				WHERE tgrelid=to_regclass($1) AND tgname=$2 AND NOT tgisinternal AND tgenabled='O'
				AND tgfoid='notify_background_task_schedule()'::regprocedure`, trigger.table, trigger.name).Scan(&definition)
			if err != nil || !strings.Contains(definition, "AFTER INSERT OR UPDATE OF "+trigger.columns) || !strings.Contains(definition, "FOR EACH ROW") {
				t.Errorf("后台任务触发器 %s 定义异常: %s, %v", trigger.name, definition, err)
			}
		}
	})

	for _, table := range entmigrate.Tables {
		var exists bool
		query := fmt.Sprintf(`SELECT to_regclass('%s.%s') IS NOT NULL`, schemaName, table.Name)
		if err := db.QueryRowContext(ctx, query).Scan(&exists); err != nil {
			t.Fatalf("检查表 %s 失败: %v", table.Name, err)
		}
		if !exists {
			t.Errorf("迁移后缺少表 %s", table.Name)
		}
	}

	expectedIndexes := map[string][]string{
		"financeinvoice_org_tax_invoice_no":     {"UNIQUE", "organization_id", "tax_invoice_no", "tax_invoice_no IS NOT NULL"},
		"financeinvoice_org_red_invoice_no":     {"UNIQUE", "organization_id", "red_invoice_no", "red_invoice_no IS NOT NULL"},
		"finance_bill_lines_active_fee_unique":  {"UNIQUE", "order_fee_id", "active = true"},
		"financebill_organization_id_bill_date": {"organization_id", "bill_date"},
		"verification_allocation_pair_unique":   {"UNIQUE", "verification_id", "cashflow_id", "bill_id"},
		"orderreleasepod_sea_master_bill_id":    {"sea_master_bill_id"},
		"orderreleasepod_sea_house_bill_id":     {"sea_house_bill_id"},
	}
	for name, fragments := range expectedIndexes {
		var definition string
		if err := db.QueryRowContext(ctx, `SELECT indexdef FROM pg_indexes WHERE schemaname = $1 AND indexname = $2`, schemaName, name).Scan(&definition); err != nil {
			t.Errorf("迁移后缺少索引 %s: %v", name, err)
			continue
		}
		for _, fragment := range fragments {
			if !strings.Contains(definition, fragment) {
				t.Errorf("索引 %s 定义缺少 %q: %s", name, fragment, definition)
			}
		}
	}

	for _, columnName := range []string{"sea_master_bill_id", "sea_house_bill_id"} {
		var nullable string
		if err := db.QueryRowContext(ctx, `SELECT is_nullable
			FROM information_schema.columns
			WHERE table_schema = $1 AND table_name = 'order_release_pods' AND column_name = $2`,
			schemaName, columnName).Scan(&nullable); err != nil {
			t.Errorf("迁移后缺少 order_release_pods.%s: %v", columnName, err)
			continue
		}
		if nullable != "YES" {
			t.Errorf("order_release_pods.%s 必须可空，实际 is_nullable=%s", columnName, nullable)
		}
	}

	var documentStructureDefault sql.NullString
	if err := db.QueryRowContext(ctx, `SELECT column_default
		FROM information_schema.columns
		WHERE table_schema = $1 AND table_name = 'sea_master_bill_order_links' AND column_name = 'document_structure'`,
		schemaName).Scan(&documentStructureDefault); err != nil {
		t.Errorf("迁移后缺少 sea_master_bill_order_links.document_structure: %v", err)
	} else if documentStructureDefault.Valid {
		t.Errorf("sea_master_bill_order_links.document_structure 不应保留默认值，实际为 %q", documentStructureDefault.String)
	}

	var checkDefinition string
	if err := db.QueryRowContext(ctx, `SELECT pg_get_constraintdef(c.oid)
		FROM pg_constraint c
		JOIN pg_namespace n ON n.oid = c.connamespace
		WHERE n.nspname = $1 AND c.conname = 'order_release_pods_document_reference_check'`,
		schemaName).Scan(&checkDefinition); err != nil {
		t.Errorf("迁移后缺少放货记录单证互斥 CHECK: %v", err)
	} else {
		for _, fragment := range []string{"shipping_document_id", "sea_master_bill_id", "sea_house_bill_id", "num_nonnulls", "<= 1"} {
			if !strings.Contains(checkDefinition, fragment) {
				t.Errorf("放货记录单证互斥 CHECK 缺少 %q: %s", fragment, checkDefinition)
			}
		}
	}

	for _, constraintName := range []string{
		"order_release_pods_sea_master_bills_release_pods",
		"order_release_pods_sea_house_bills_release_pods",
	} {
		var deleteRule string
		if err := db.QueryRowContext(ctx, `SELECT delete_rule
			FROM information_schema.referential_constraints
			WHERE constraint_schema = $1 AND constraint_name = $2`,
			schemaName, constraintName).Scan(&deleteRule); err != nil {
			t.Errorf("迁移后缺少真实海运单证外键 %s: %v", constraintName, err)
			continue
		}
		if deleteRule != "NO ACTION" {
			t.Errorf("真实海运单证外键 %s delete_rule=%q，期望 NO ACTION", constraintName, deleteRule)
		}
	}

	t.Run("财务终态结构与约束", func(t *testing.T) {
		var retiredColumns int
		err := db.QueryRowContext(ctx, `SELECT count(*) FROM information_schema.columns
			WHERE table_schema=current_schema() AND (
				(table_name='finance_bills' AND column_name IN ('status','confirmed_at','confirmed_by'))
				OR (table_name='finance_custom_settings' AND column_name LIKE 'billed_fee_%')
			)`).Scan(&retiredColumns)
		if err != nil || retiredColumns != 0 {
			t.Errorf("账单状态或已建账费用策略字段仍存在: 数量=%d, 错误=%v", retiredColumns, err)
		}

		var nullable, invoiceDefault, invoiceStatusCheck string
		err = db.QueryRowContext(ctx, `SELECT b.is_nullable, i.column_default, pg_get_constraintdef(c.oid)
			FROM information_schema.columns b
			JOIN information_schema.columns i ON i.table_schema=b.table_schema
			JOIN pg_constraint c ON c.conrelid='finance_invoices'::regclass AND c.conname='finance_invoices_status_check'
			WHERE b.table_schema=current_schema() AND b.table_name='finance_bills' AND b.column_name='created_by'
			AND i.table_name='finance_invoices' AND i.column_name='status'`).Scan(&nullable, &invoiceDefault, &invoiceStatusCheck)
		if err != nil || nullable != "NO" || invoiceDefault != "'ISSUED'::character varying" || strings.Contains(invoiceStatusCheck, "'DRAFT'") {
			t.Errorf("建账人必填或发票状态约束异常: 可空=%q, 默认值=%q, 约束=%q, 错误=%v", nullable, invoiceDefault, invoiceStatusCheck, err)
		}
		var billCreatorFK string
		err = db.QueryRowContext(ctx, `SELECT pg_get_constraintdef(oid) FROM pg_constraint
			WHERE conrelid='finance_bills'::regclass AND conname='finance_bills_users_created_finance_bills'`).Scan(&billCreatorFK)
		if err != nil || billCreatorFK != "FOREIGN KEY (created_by) REFERENCES users(id)" {
			t.Errorf("建账人外键异常: %q, 错误=%v", billCreatorFK, err)
		}
	})
}

func coldStartSeedSnapshot(t *testing.T, ctx context.Context, db *sql.DB) string {
	t.Helper()
	var snapshot string
	err := db.QueryRowContext(ctx, `SELECT jsonb_build_array(
		(SELECT jsonb_agg(to_jsonb(c) ORDER BY id) FROM currencies c),
		(SELECT jsonb_agg(to_jsonb(u) ORDER BY id) FROM billing_units u),
		(SELECT jsonb_agg(to_jsonb(m) ORDER BY id) FROM master_data_items m),
		(SELECT jsonb_agg(to_jsonb(f) ORDER BY id) FROM fee_setting_templates f),
		(SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM permissions p)
	)::text`).Scan(&snapshot)
	if err != nil {
		t.Fatal(err)
	}
	return snapshot
}

func TestPostgresChecksumRepairMigration(t *testing.T) {
	if os.Getenv("RONCIN_POSTGRES_MIGRATION_TEST") != "1" {
		t.Skip("设置 RONCIN_POSTGRES_MIGRATION_TEST=1 后运行真实 PostgreSQL 迁移测试")
	}
	source := os.Getenv("DATABASE_SOURCE")
	if source == "" {
		t.Fatal("DATABASE_SOURCE 不能为空")
	}

	db, err := sql.Open("pgx", source)
	if err != nil {
		t.Fatalf("打开 PostgreSQL 失败: %v", err)
	}
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	t.Cleanup(func() { _ = db.Close() })
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	if err := db.PingContext(ctx); err != nil {
		t.Fatalf("连接 PostgreSQL 失败: %v", err)
	}

	schemaName := "roncin_checksum_repair_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	quotedSchema := `"` + schemaName + `"`
	if _, err := db.ExecContext(ctx, "CREATE SCHEMA "+quotedSchema); err != nil {
		t.Fatalf("创建临时 Schema 失败: %v", err)
	}
	t.Cleanup(func() {
		cleanupCtx, cleanupCancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cleanupCancel()
		if _, err := db.ExecContext(cleanupCtx, "DROP SCHEMA "+quotedSchema+" CASCADE"); err != nil {
			t.Errorf("删除临时 Schema 失败: %v", err)
		}
	})
	if _, err := db.ExecContext(ctx, "SET search_path TO "+quotedSchema+", public"); err != nil {
		t.Fatalf("切换临时 Schema 失败: %v", err)
	}

	dir := t.TempDir()
	migrationPath := filepath.Join(dir, "20260910140000_repair_probe.sql")
	initialContent := "CREATE TABLE repair_probe (id integer PRIMARY KEY);"
	if err := os.WriteFile(migrationPath, []byte(initialContent), 0o600); err != nil {
		t.Fatalf("写入迁移文件失败: %v", err)
	}
	if err := Apply(ctx, db, dir); err != nil {
		t.Fatalf("首次迁移失败: %v", err)
	}

	// 模拟开发期把已应用的迁移文件继续改写。
	editedContent := "CREATE TABLE repair_probe (id integer PRIMARY KEY, note text);"
	if err := os.WriteFile(migrationPath, []byte(editedContent), 0o600); err != nil {
		t.Fatalf("改写迁移文件失败: %v", err)
	}
	if err := Apply(ctx, db, dir); err == nil || !strings.Contains(err.Error(), "校验和不一致") {
		t.Fatalf("严格模式应因校验和不一致失败，实际错误: %v", err)
	}

	var repaired []string
	if err := ApplyWithOptions(ctx, db, dir, Options{
		AllowChecksumRepair: true,
		ChecksumRepaired: func(version, oldChecksum, newChecksum string) {
			repaired = append(repaired, version)
		},
	}); err != nil {
		t.Fatalf("重录校验和后迁移失败: %v", err)
	}
	if len(repaired) != 1 || repaired[0] != "20260910140000_repair_probe" {
		t.Fatalf("重录回调异常: %#v", repaired)
	}
	editedHash := sha256.Sum256([]byte(editedContent))
	var storedChecksum string
	if err := db.QueryRowContext(ctx, `SELECT checksum FROM schema_migrations WHERE version = $1`, "20260910140000_repair_probe").Scan(&storedChecksum); err != nil {
		t.Fatalf("读取迁移记录失败: %v", err)
	}
	if storedChecksum != hex.EncodeToString(editedHash[:]) {
		t.Fatalf("迁移记录未更新为当前文件校验和: %s", storedChecksum)
	}
	if err := Apply(ctx, db, dir); err != nil {
		t.Fatalf("重录后严格模式重复执行失败: %v", err)
	}
}
