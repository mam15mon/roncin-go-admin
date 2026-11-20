-- 流水保存即生效，旧草稿和取消流水须在环境重建前明确处理。
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM finance_cashflows WHERE status <> 'CONFIRMED') THEN
        RAISE EXCEPTION '存在未生效的收付流水，不能删除状态字段';
    END IF;
END $$;

ALTER TABLE finance_cashflows
    DROP COLUMN confirmed_at,
    DROP COLUMN confirmed_by,
    DROP COLUMN cancelled_at,
    DROP COLUMN cancelled_by,
    DROP COLUMN cancellation_reason,
    DROP COLUMN status;

CREATE INDEX financecashflow_organization_id_transaction_date
    ON finance_cashflows (organization_id, transaction_date);
