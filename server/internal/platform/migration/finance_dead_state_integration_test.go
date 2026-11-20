package migration

import (
	"context"
	"database/sql"
	"strings"
	"testing"
)

const (
	retireBilledFeePolicyMigration = "20261120140000_retire_billed_fee_edit_policy.sql"
	retireInvoiceDraftMigration    = "20261120150000_retire_finance_invoice_draft.sql"
	retireBillStateMigration       = "20261120160000_retire_finance_bill_state.sql"
)

// 从正式前缀升级，保留信用策略整行，仅剔除明确退役的七列。
func TestFinanceDeadStateMigrationPreservesCreditPolicy(t *testing.T) {
	db, dir := financeDeadStateFixture(t, "20261120130000_finance_verification_delete.sql")
	mustBoundarySQL(t, db, `INSERT INTO finance_custom_settings
 (id,created_at,updated_at,organization_id,credit_limit_selection_allowed,version,updated_by,
 billed_fee_edit_enabled,billed_fee_name_editable,billed_fee_currency_editable,
 billed_fee_exchange_rate_editable,billed_fee_quantity_editable,billed_fee_unit_price_editable,billed_fee_tax_rate_editable)
 VALUES ('70000000-0000-0000-0000-000000000001','2026-09-01T00:00:00Z','2026-09-02T00:00:00Z',
 '10000000-0000-0000-0000-000000000002',false,7,'20000000-0000-0000-0000-000000000001',true,true,true,true,true,true,true)`)
	before := financeMigrationText(t, db, `SELECT (to_jsonb(s)-ARRAY[
 'billed_fee_edit_enabled','billed_fee_name_editable','billed_fee_currency_editable',
 'billed_fee_exchange_rate_editable','billed_fee_quantity_editable','billed_fee_unit_price_editable',
 'billed_fee_tax_rate_editable'])::text FROM finance_custom_settings s`)
	afterDir := postgresMigrationDirThrough(t, dir, retireBilledFeePolicyMigration)
	for attempt := 0; attempt < 2; attempt++ {
		if err := Apply(context.Background(), db, afterDir); err != nil {
			t.Fatal(err)
		}
		if after := financeMigrationText(t, db, `SELECT to_jsonb(s)::text FROM finance_custom_settings s`); after != before {
			t.Fatalf("退役费用策略修改了信用额度策略或维护元数据: %s", boundarySnapshotDiff(t, before, after))
		}
	}
	assertBoundaryCount(t, db, `SELECT count(*) FROM information_schema.columns
 WHERE table_schema=current_schema() AND table_name='finance_custom_settings' AND column_name LIKE 'billed_fee_%'`, 0)
	assertBoundaryCount(t, db, `SELECT count(*) FROM schema_migrations WHERE version='20261120140000_retire_billed_fee_edit_policy'`, 1)
	// 剩余策略仍可独立更新，版本和操作人没有被重建或重置。
	mustBoundarySQL(t, db, `UPDATE finance_custom_settings SET credit_limit_selection_allowed=true, version=version+1`)
	assertBoundaryCount(t, db, `SELECT count(*) FROM finance_custom_settings
 WHERE credit_limit_selection_allowed AND version=8 AND updated_by='20000000-0000-0000-0000-000000000001'`, 1)
}

func TestFinanceDeadStateMigrationRejectsDraftInvoiceAtomically(t *testing.T) {
	db, dir := financeDeadStateFixture(t, retireBilledFeePolicyMigration)
	mustBoundarySQL(t, db, `INSERT INTO finance_invoices
 (id,created_at,updated_at,organization_id,record_no,idempotency_key,direction,status,invoice_type,
 settlement_party_id,settlement_party_name,currency,base_currency,total_amount,net_amount,tax_amount,bill_count,
 tax_invoice_no,invoice_date,issued_at,issued_by,exchange_rate,exchange_rate_source,exchange_rate_date,base_currency_amount)
 VALUES
 ('70000000-0000-0000-0000-000000000011',now(),now(),'10000000-0000-0000-0000-000000000002',
 'MIGRATION-DRAFT','migration-draft','RECEIVABLE','DRAFT','DIGITAL_NORMAL',
 '50000000-0000-0000-0000-000000000001','迁移客商','CNY','CNY',106,100,6,1,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL),
 ('70000000-0000-0000-0000-000000000012',now(),now(),'10000000-0000-0000-0000-000000000002',
 'MIGRATION-ISSUED','migration-issued','RECEIVABLE','ISSUED','DIGITAL_NORMAL',
 '50000000-0000-0000-0000-000000000001','迁移客商','CNY','CNY',106,100,6,1,'TAX-ISSUED','2026-11-20',
 '2026-11-20T00:00:00Z','20000000-0000-0000-0000-000000000001',1,'MANUAL','2026-11-20',106)`)
	// 作废票的有/无汇率快照以及红冲票都属于合法历史，去草稿不能改写它们。
	mustBoundarySQL(t, db, `INSERT INTO finance_invoices
 SELECT (jsonb_populate_record(NULL::finance_invoices,to_jsonb(i)||patch.value)).*
 FROM finance_invoices i CROSS JOIN (VALUES
 ('{"id":"70000000-0000-0000-0000-000000000013","record_no":"MIGRATION-CANCELLED","idempotency_key":"migration-cancelled",
 "tax_invoice_no":"TAX-CANCELLED","status":"CANCELLED","cancelled_at":"2026-11-20T02:00:00Z",
 "cancelled_by":"20000000-0000-0000-0000-000000000001","cancellation_reason":"原登记作废"}'::jsonb),
 ('{"id":"70000000-0000-0000-0000-000000000014","record_no":"MIGRATION-CANCELLED-EMPTY","idempotency_key":"migration-cancelled-empty",
 "status":"CANCELLED","tax_invoice_no":null,"invoice_date":null,"issued_at":null,"issued_by":null,
 "exchange_rate":null,"exchange_rate_source":null,"exchange_rate_date":null,"base_currency_amount":null,
 "cancelled_at":"2026-11-20T02:00:00Z","cancelled_by":"20000000-0000-0000-0000-000000000001","cancellation_reason":"历史取消记录"}'::jsonb),
 ('{"id":"70000000-0000-0000-0000-000000000015","record_no":"MIGRATION-RED","idempotency_key":"migration-red",
 "tax_invoice_no":"TAX-RED","status":"RED_FLUSHED","red_invoice_no":"RED-001","red_invoice_date":"2026-11-20",
 "red_flushed_at":"2026-11-20T02:00:00Z","red_flushed_by":"20000000-0000-0000-0000-000000000001","red_flush_reason":"原登记红冲"}'::jsonb)
 ) AS patch(value) WHERE i.record_no='MIGRATION-ISSUED'`)
	snapshot := func() string {
		return financeMigrationText(t, db, `SELECT jsonb_agg(to_jsonb(i) ORDER BY id)::text FROM finance_invoices i`)
	}
	before, beforeSchema := snapshot(), financeTableSchemaSnapshot(t, db, "finance_invoices")
	afterDir := postgresMigrationDirThrough(t, dir, retireInvoiceDraftMigration)
	err := Apply(context.Background(), db, afterDir)
	if err == nil || !strings.Contains(err.Error(), "存在草稿发票") {
		t.Fatalf("期望草稿发票阻断迁移，得到 %v", err)
	}
	if snapshot() != before || financeTableSchemaSnapshot(t, db, "finance_invoices") != beforeSchema {
		t.Fatal("拒绝草稿发票后数据、默认值、约束或索引发生变化")
	}
	assertBoundaryCount(t, db, `SELECT count(*) FROM schema_migrations WHERE version='20261120150000_retire_finance_invoice_draft'`, 0)
	// 人工按真实票据完成登记后重试；不由迁移猜测或补填票据内容。
	mustBoundarySQL(t, db, `UPDATE finance_invoices SET status='ISSUED',tax_invoice_no='TAX-DRAFT',
 invoice_date='2026-11-20',issued_at='2026-11-20T01:00:00Z',issued_by='20000000-0000-0000-0000-000000000001',
 exchange_rate=1,exchange_rate_source='MANUAL',exchange_rate_date='2026-11-20',base_currency_amount=106
 WHERE record_no='MIGRATION-DRAFT'`)
	before = snapshot()
	for attempt := 0; attempt < 2; attempt++ {
		if err := Apply(context.Background(), db, afterDir); err != nil {
			t.Fatal(err)
		}
		if snapshot() != before {
			t.Fatal("发票退役迁移修改了正常票据内容")
		}
	}
	assertBoundaryCount(t, db, `SELECT count(*) FROM information_schema.columns WHERE table_schema=current_schema()
 AND table_name='finance_invoices' AND column_name='status' AND column_default='''ISSUED''::character varying'`, 1)
	assertBoundaryCount(t, db, `SELECT count(*) FROM schema_migrations WHERE version='20261120150000_retire_finance_invoice_draft'`, 1)
	if _, err := db.Exec(`UPDATE finance_invoices SET status='DRAFT'
 WHERE record_no='MIGRATION-DRAFT'`); err == nil || !strings.Contains(err.Error(), "finance_invoices_status_check") {
		t.Fatalf("迁移后数据库应拒绝草稿状态，得到 %v", err)
	}
}

func TestFinanceDeadStateMigrationRejectsInvalidBillsAndPreservesCreators(t *testing.T) {
	db, dir := financeDeadStateFixture(t, retireInvoiceDraftMigration)
	mustBoundarySQL(t, db, `INSERT INTO users(id,created_at,updated_at,username,display_name)
 VALUES('20000000-0000-0000-0000-000000000002',now(),now(),'finance-migration-user-2','第二位建账人');
 INSERT INTO finance_bills
 (id,created_at,updated_at,organization_id,bill_no,idempotency_key,direction,status,
 settlement_party_id,settlement_party_name,currency,base_currency,total_amount,net_amount,tax_amount,
 base_currency_amount,fee_count,bill_date,due_date,note,version,confirmed_at,confirmed_by,
 exchange_rate,exchange_rate_source,exchange_rate_date,settlement_account_id,
 settlement_account_name,settlement_account_holder,settlement_bank_name,settlement_bank_account,settlement_account_currency)
 SELECT id,'2026-11-01T01:00:00Z','2026-11-02T02:00:00Z','10000000-0000-0000-0000-000000000002',
 code,code,'RECEIVABLE',status,'50000000-0000-0000-0000-000000000001','迁移客商','CNY','CNY',106,100,6,
 106,1,'2026-11-01','2026-11-30','保留历史快照',7,confirmed_at,confirmed_by,
 1,'MANUAL','2026-11-01','60000000-0000-0000-0000-000000000001','历史账户','历史户名','历史银行','历史账号','CNY'
 FROM (VALUES
 ('70000000-0000-0000-0000-000000000021'::uuid,'MIGRATION-BILL-DRAFT','DRAFT',NULL::timestamptz,NULL::uuid),
 ('70000000-0000-0000-0000-000000000022'::uuid,'MIGRATION-BILL-NO-CREATOR','CONFIRMED',NULL::timestamptz,NULL::uuid),
 ('70000000-0000-0000-0000-000000000023'::uuid,'MIGRATION-BILL-VALID','CONFIRMED',
 '2026-11-01T03:00:00Z'::timestamptz,'20000000-0000-0000-0000-000000000001'::uuid)
 ) AS fixture(id,code,status,confirmed_at,confirmed_by)`)
	snapshot := func() string {
		return financeMigrationText(t, db, `SELECT jsonb_agg(to_jsonb(b) ORDER BY id)::text FROM finance_bills b`)
	}
	afterDir := postgresMigrationDirThrough(t, dir, retireBillStateMigration)
	for _, step := range []struct {
		name, wantError, repair string
	}{
		{"草稿账单", "存在非已确认账单", `UPDATE finance_bills SET status='CONFIRMED',
 confirmed_at='2026-11-01T04:00:00Z',confirmed_by='20000000-0000-0000-0000-000000000002'
 WHERE bill_no='MIGRATION-BILL-DRAFT'`},
		{"缺少建账人", "存在缺少建账人的账单", `UPDATE finance_bills SET
 confirmed_at='2026-11-01T05:00:00Z',confirmed_by='20000000-0000-0000-0000-000000000001'
 WHERE bill_no='MIGRATION-BILL-NO-CREATOR'`},
	} {
		before, beforeSchema := snapshot(), financeTableSchemaSnapshot(t, db, "finance_bills")
		err := Apply(context.Background(), db, afterDir)
		if err == nil || !strings.Contains(err.Error(), step.wantError) {
			t.Fatalf("%s应阻断迁移，得到 %v", step.name, err)
		}
		if snapshot() != before || financeTableSchemaSnapshot(t, db, "finance_bills") != beforeSchema {
			t.Fatalf("拒绝%s后账单数据、列、约束或索引发生变化", step.name)
		}
		assertBoundaryCount(t, db, `SELECT count(*) FROM schema_migrations WHERE version='20261120160000_retire_finance_bill_state'`, 0)
		// 用明确的真实操作人修正夹具，再验证下一个阻断点；迁移本身不得填人。
		mustBoundarySQL(t, db, step.repair)
	}
	before := financeMigrationText(t, db, `SELECT jsonb_agg(
 (to_jsonb(b)-ARRAY['status','confirmed_at','confirmed_by'])||jsonb_build_object('created_by',confirmed_by)
 ORDER BY id)::text FROM finance_bills b`)
	for attempt := 0; attempt < 2; attempt++ {
		if err := Apply(context.Background(), db, afterDir); err != nil {
			t.Fatal(err)
		}
		if after := snapshot(); after != before {
			t.Fatal("账单去状态迁移修改了建账人归属、版本、时间或其他历史快照")
		}
	}
	assertBoundaryCount(t, db, `SELECT count(*) FROM information_schema.columns WHERE table_schema=current_schema()
 AND table_name='finance_bills' AND column_name IN ('status','confirmed_at','confirmed_by')`, 0)
	assertBoundaryCount(t, db, `SELECT count(*) FROM information_schema.columns WHERE table_schema=current_schema()
 AND table_name='finance_bills' AND column_name='created_by' AND is_nullable='NO'`, 1)
	assertBoundaryCount(t, db, `SELECT count(*) FROM pg_constraint WHERE conrelid='finance_bills'::regclass
 AND conname IN ('finance_bills_confirmation_consistency','finance_bills_status_check','finance_bills_users_confirmed_finance_bills')`, 0)
	assertBoundaryCount(t, db, `SELECT count(*) FROM pg_constraint c JOIN pg_attribute a
 ON a.attrelid=c.conrelid AND a.attnum=ANY(c.conkey)
 WHERE c.conrelid='finance_bills'::regclass AND c.conname='finance_bills_users_created_finance_bills'
 AND c.confrelid='users'::regclass AND c.contype='f' AND c.confdeltype='a' AND a.attname='created_by'`, 1)
	assertBoundaryCount(t, db, `SELECT count(*) FROM pg_indexes WHERE schemaname=current_schema()
 AND tablename='finance_bills' AND indexname='financebill_organization_id_status_bill_date'`, 0)
	index := financeMigrationText(t, db, `SELECT pg_get_indexdef(indexrelid) FROM pg_index
 WHERE indrelid='finance_bills'::regclass AND indexrelid=to_regclass('financebill_organization_id_bill_date')`)
	if !strings.Contains(index, "(organization_id, bill_date)") {
		t.Fatalf("账单日期索引定义异常: %s", index)
	}
	assertBoundaryCount(t, db, `SELECT count(*) FROM schema_migrations WHERE version='20261120160000_retire_finance_bill_state'`, 1)
	for _, invalid := range []struct {
		query, wantError string
	}{
		{`UPDATE finance_bills SET created_by=NULL WHERE bill_no='MIGRATION-BILL-VALID'`, `null value in column "created_by"`},
		{`UPDATE finance_bills SET created_by='ffffffff-ffff-ffff-ffff-ffffffffffff' WHERE bill_no='MIGRATION-BILL-VALID'`, "finance_bills_users_created_finance_bills"},
	} {
		if _, err := db.Exec(invalid.query); err == nil || !strings.Contains(err.Error(), invalid.wantError) {
			t.Fatalf("迁移后应拒绝非法建账人，得到 %v", err)
		}
	}
	if snapshot() != before {
		t.Fatal("非法建账人写入失败后修改了账单")
	}
}

func financeDeadStateFixture(t *testing.T, through string) (*sql.DB, string) {
	t.Helper()
	db, dir := companyBoundaryFixture(t)
	if err := Apply(context.Background(), db, postgresMigrationDirThrough(t, dir, through)); err != nil {
		t.Fatal(err)
	}
	mustBoundarySQL(t, db, `INSERT INTO users(id,created_at,updated_at,username,display_name)
 VALUES('20000000-0000-0000-0000-000000000001',now(),now(),'finance-migration-user','迁移操作人');
 INSERT INTO partners(id,created_at,updated_at,organization_id,legal_name,normalized_name)
 VALUES('50000000-0000-0000-0000-000000000001',now(),now(),'10000000-0000-0000-0000-000000000002','迁移客商','迁移客商')`)
	return db, dir
}

func financeMigrationText(t *testing.T, db *sql.DB, query string, args ...any) string {
	t.Helper()
	var value string
	if err := db.QueryRow(query, args...).Scan(&value); err != nil {
		t.Fatal(err)
	}
	return value
}

// 同时核对列（含默认值）、CHECK/FK 和索引，不能仅以数据未变判定原子回滚。
func financeTableSchemaSnapshot(t *testing.T, db *sql.DB, table string) string {
	t.Helper()
	return financeMigrationText(t, db, `WITH target_table AS MATERIALIZED (
 SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname=current_schema() AND c.relname=$1
 ), target_constraints AS MATERIALIZED (
 SELECT c.oid,c.conname FROM pg_constraint c JOIN target_table t ON t.oid=c.conrelid
 ), target_indexes AS MATERIALIZED (
 SELECT i.indexrelid FROM pg_index i JOIN target_table t ON t.oid=i.indrelid
 ) SELECT jsonb_build_object(
 'columns',(SELECT jsonb_agg(to_jsonb(c) ORDER BY ordinal_position) FROM information_schema.columns c
 WHERE table_schema=current_schema() AND table_name=$1),
 'constraints',(SELECT jsonb_agg(jsonb_build_array(conname,pg_get_constraintdef(oid)) ORDER BY conname) FROM target_constraints),
 'indexes',(SELECT jsonb_agg(pg_get_indexdef(indexrelid) ORDER BY indexrelid) FROM target_indexes))::text`, table)
}
