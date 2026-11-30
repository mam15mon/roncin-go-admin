package data

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	auditent "github.com/roncin/roncin-go-admin/server/internal/data/ent/auditlog"
	"github.com/shopspring/decimal"
)

func TestExchangeRateWritesUseSingleTransactionConnectionPostgres(t *testing.T) {
	data, cleanup := getIntegrationData(t)
	defer cleanup()
	_, companyID := newCrossCalcOrgTree(t, data)
	data.sqlDB.SetMaxOpenConns(1)
	if got := data.sqlDB.Stats().MaxOpenConnections; got != 1 {
		t.Fatalf("测试必须限制为一条连接，实际 %d", got)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	actor, err := data.db.User.Create().SetDisplayName("汇率导入测试用户").Save(ctx)
	if err != nil {
		t.Fatal(err)
	}
	repo := NewExchangeRateRepo(data)
	week := time.Date(2026, 9, 14, 0, 0, 0, 0, biz.ExchangeRateBusinessLocation())
	rate := decimal.RequireFromString("1.3500")
	setting := &biz.ExchangeRateSetting{
		ID: uuid.New(), OrganizationID: &companyID, FromCurrency: "USD", ToCurrency: "CAD",
		EffectiveFrom: week.Format(time.RFC3339), EffectiveTo: weekEndPointerForTest(week),
		ARRate: &rate, APRate: &rate, Rate: rate,
	}
	// 在真实写入连接中验证持锁。单连接下若另借连接加锁，写入会等到超时。
	if _, err := data.sqlDB.ExecContext(ctx, `
		CREATE FUNCTION test_exchange_rate_lock() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN
			IF NOT EXISTS (
				SELECT 1 FROM pg_locks
				WHERE locktype = 'advisory' AND pid = pg_backend_pid() AND granted
					AND classid = CASE WHEN hashtext('exchange-rate-weekly:' || NEW.organization_id::text) < 0 THEN 4294967295 ELSE 0 END
					AND objid = (hashtext('exchange-rate-weekly:' || NEW.organization_id::text)::bigint & 4294967295)
					AND objsubid = 1
			) THEN
				RAISE EXCEPTION '周汇率写入的事务连接未持有公司锁';
			END IF;
			RETURN NEW;
		END $$;
		CREATE TRIGGER test_exchange_rate_lock BEFORE INSERT OR UPDATE ON exchange_rate_settings
			FOR EACH ROW EXECUTE FUNCTION test_exchange_rate_lock();
	`); err != nil {
		t.Fatal(err)
	}
	audit := &biz.AuditEvent{Action: "test.exchange_rate.write", Result: "success"}
	saved, err := repo.UpsertWeeklyBatch(ctx, biz.ExchangeRateSettingSourceBOCSync, []*biz.ExchangeRateSetting{setting}, audit)
	if err != nil || len(saved) != 1 {
		t.Fatalf("单连接应能写入周汇率及审计，实际 %+v %v", saved, err)
	}
	var locks int
	assertReleased := func() {
		t.Helper()
		if err := data.sqlDB.QueryRowContext(ctx, "SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND pid = pg_backend_pid()").Scan(&locks); err != nil || locks != 0 {
			t.Fatalf("事务结束应释放锁，锁数 %d，错误 %v", locks, err)
		}
	}
	assertReleased()

	now := time.Now()
	token := uuid.NewString()
	batch := &biz.ExchangeRateImportBatch{
		ID: uuid.New(), OrganizationID: companyID, OwnerOrganizationID: companyID, CreatedBy: actor.ID,
		FileName: "汇率.xlsx", FileChecksum: token, TemplateVersion: biz.ExchangeRateImportTemplateVersion,
		Status: biz.ExchangeRateImportPreviewReady, PreviewTokenHash: token, ExpiresAt: now.Add(time.Minute),
		TotalCount: 1, ValidCount: 1, Rows: []*biz.ExchangeRateImportRow{{
			RowNumber: 2, FromCurrency: "USD", ToCurrency: "CAD", ARRate: "1.4400", APRate: "1.4600", Rate: "1.4500",
			EffectiveFrom: setting.EffectiveFrom, EffectiveTo: setting.EffectiveTo,
			Status: biz.ExchangeRateImportRowValid, SettingID: uuid.New(),
		}},
	}
	if _, err := repo.CreateImportPreview(ctx, batch, &biz.AuditEvent{Action: "test.exchange_rate.preview", Result: "success"}); err != nil {
		t.Fatal(err)
	}
	if _, err := repo.ConfirmImport(ctx, companyID, companyID, actor.ID, token, "confirm", now, &biz.AuditEvent{Action: "test.exchange_rate.import", Result: "invalid"}); err == nil {
		t.Fatal("审计写入失败应回滚汇率和批次状态")
	}
	assertReleased()
	unchanged, err := data.db.ExchangeRateSetting.Get(ctx, setting.ID)
	if err != nil || unchanged.Source != biz.ExchangeRateSettingSourceBOCSync {
		t.Fatalf("失败确认后原设置应保留，实际 %+v %v", unchanged, err)
	}
	for range 2 {
		confirmed, err := repo.ConfirmImport(ctx, companyID, companyID, actor.ID, token, "confirm", now, &biz.AuditEvent{Action: "test.exchange_rate.import", Result: "success"})
		if err != nil || confirmed.Status != biz.ExchangeRateImportImported || confirmed.ImportedCount != 1 {
			t.Fatalf("单连接应能确认及幂等重放，实际 %+v %v", confirmed, err)
		}
	}
	assertReleased()
	updated, err := data.db.ExchangeRateSetting.Get(ctx, setting.ID)
	if err != nil || updated.Source != biz.ExchangeRateSettingSourceImport || updated.Rate != "1.45000000" {
		t.Fatalf("确认导入应更新同一设置，实际 %+v %v", updated, err)
	}
	if count, err := data.db.AuditLog.Query().Where(auditent.ActionIn("test.exchange_rate.write", "test.exchange_rate.import")).Count(ctx); err != nil || count != 2 {
		t.Fatalf("每次成功写入应各有一次审计，实际 %d %v", count, err)
	}
}
