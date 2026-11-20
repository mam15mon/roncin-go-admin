-- 账单创建即生效。保留实际建账人，遇到无法归属的旧账单时停止迁移。
LOCK TABLE finance_bills IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM finance_bills WHERE status <> 'CONFIRMED') THEN
        RAISE EXCEPTION '存在非已确认账单，停止迁移';
    END IF;
    IF EXISTS (SELECT 1 FROM finance_bills WHERE confirmed_by IS NULL) THEN
        RAISE EXCEPTION '存在缺少建账人的账单，停止迁移';
    END IF;
END $$;

DROP INDEX financebill_organization_id_status_bill_date;
ALTER TABLE finance_bills
    DROP CONSTRAINT finance_bills_confirmation_consistency,
    DROP CONSTRAINT finance_bills_status_check,
    DROP COLUMN status,
    DROP COLUMN confirmed_at;
ALTER TABLE finance_bills RENAME COLUMN confirmed_by TO created_by;
ALTER TABLE finance_bills RENAME CONSTRAINT finance_bills_users_confirmed_finance_bills TO finance_bills_users_created_finance_bills;
ALTER TABLE finance_bills ALTER COLUMN created_by SET NOT NULL;
CREATE INDEX financebill_organization_id_bill_date ON finance_bills (organization_id, bill_date);
