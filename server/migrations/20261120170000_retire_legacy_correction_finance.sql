-- 改单前必须先回退原账务、冲回费用不再建账，旧「更正冲回账单 / 更正内部对冲」链路退役。
-- 替代费用在财务里按普通费用处理；遇到旧更正账务数据时停止迁移，不做自动修复。
LOCK TABLE finance_bills, finance_nettings, finance_netting_allocations IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM finance_bills WHERE purpose <> 'NORMAL') THEN
        RAISE EXCEPTION '存在更正冲回账单，停止迁移';
    END IF;
    IF EXISTS (SELECT 1 FROM finance_nettings WHERE correction_request_id IS NOT NULL) THEN
        RAISE EXCEPTION '存在更正对冲，停止迁移';
    END IF;
    IF EXISTS (SELECT 1 FROM finance_netting_allocations WHERE source_fee_id IS NOT NULL) THEN
        RAISE EXCEPTION '存在定向来源费用的对冲分摊，停止迁移';
    END IF;
END $$;

-- 列上的 CHECK、NOT NULL 与外键随列一并删除。
ALTER TABLE finance_bills DROP COLUMN purpose;
ALTER TABLE finance_nettings DROP COLUMN correction_request_id;
ALTER TABLE finance_netting_allocations DROP COLUMN source_fee_id;
