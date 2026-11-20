-- 核销撤销改为按结算顺序物理删除；失效历史必须先经明确的数据清理。
DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM finance_verifications WHERE status = 'REVERSED')
 OR EXISTS (SELECT 1 FROM finance_verification_allocations WHERE NOT active) THEN
  RAISE EXCEPTION '存在已反核销单或失效分摊，请先核对清库范围';
 END IF;
END $$;
ALTER TABLE finance_verifications DROP COLUMN status, DROP COLUMN reversed_at, DROP COLUMN reversed_by, DROP COLUMN reversal_reason;
ALTER TABLE finance_verification_allocations DROP COLUMN active;
CREATE INDEX IF NOT EXISTS financeverification_org_verification_date ON finance_verifications(organization_id, verification_date);
CREATE INDEX IF NOT EXISTS financeverificationallocation_verification_id ON finance_verification_allocations(verification_id);
CREATE INDEX IF NOT EXISTS financeverificationallocation_cashflow_id ON finance_verification_allocations(cashflow_id);
CREATE INDEX IF NOT EXISTS financeverificationallocation_bill_id ON finance_verification_allocations(bill_id);
UPDATE permissions SET key = 'system.finance.verification.delete', name = '删除核销'
 WHERE key = 'system.finance.verification.reverse';
