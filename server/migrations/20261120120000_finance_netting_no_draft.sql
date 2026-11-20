-- 新部署从空库迁移，异常旧对冲须先明确处理。保留有效对冲的原生效时间。
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM finance_nettings WHERE status <> 'CONFIRMED' OR confirmed_at IS NULL)
       OR EXISTS (SELECT 1 FROM finance_netting_allocations WHERE NOT active) THEN
        RAISE EXCEPTION '存在未生效或已撤销的旧对冲，需先处理后再迁移';
    END IF;
END $$;

ALTER TABLE finance_nettings RENAME COLUMN confirmed_at TO effective_at;
ALTER TABLE finance_nettings
    ALTER COLUMN effective_at SET NOT NULL,
    DROP COLUMN status,
    DROP COLUMN confirmed_by,
    DROP COLUMN cancelled_at,
    DROP COLUMN cancelled_by,
    DROP COLUMN cancellation_reason,
    DROP COLUMN reversed_at,
    DROP COLUMN reversed_by,
    DROP COLUMN reversal_reason;
ALTER TABLE finance_netting_allocations DROP COLUMN active;

CREATE INDEX financenetting_organization_id_created_at ON finance_nettings (organization_id, created_at);
CREATE INDEX financenettingallocation_bill_id ON finance_netting_allocations (bill_id);
CREATE INDEX financenettingallocation_netting_id ON finance_netting_allocations (netting_id);
UPDATE permissions
SET key = 'system.finance.netting.delete'
WHERE key = 'system.finance.netting.reverse';
