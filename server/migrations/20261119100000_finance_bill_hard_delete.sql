-- 账单取消退役（11-19-bill-hard-delete）：账单只供内部查看，「取消」改为物理删除。
-- 1. 校验存量 CANCELLED 账单不存在任何有效发票关联、有效免票、有效核销分摊、有效或草稿
--    对冲分摊；存在即整体失败，禁止借迁移级联删除仍有效的金融事实。
-- 2. 按外键顺序物理删除 CANCELLED 账单及指向它们的全部关联行：发票费用分摊（经账单行或
--    发票关联）→ 发票关联 → 免票记录 → 核销分摊 → 对冲分摊 → 账单行 → 账单。
--    发票、核销单、对冲单、资金流水等单据本身保留。
-- 3. 删除 cancelled_at / cancelled_by / cancellation_reason 三列；依赖这些列的
--    cancellation_consistency CHECK 与 cancelled_by 外键随列自动删除。
-- 4. 状态 CHECK 收紧为 DRAFT / CONFIRMED。开发库来自 Ent 自动迁移期，缺少正式链中的
--    finance_bills_status_check，仅此一处使用 IF EXISTS 兼容，正式链与开发库均可重放。
-- 本文件由迁移执行器在单一事务内提交。

DO $$
DECLARE
    conflict_count bigint;
BEGIN
    SELECT
        (SELECT count(*) FROM "finance_invoice_bills" x JOIN "finance_bills" b ON b.id = x.bill_id
          WHERE b."status" = 'CANCELLED' AND x.active = TRUE)
      + (SELECT count(*) FROM "finance_invoice_exemptions" x JOIN "finance_bills" b ON b.id = x.bill_id
          WHERE b."status" = 'CANCELLED' AND x.revoked_at IS NULL)
      + (SELECT count(*) FROM "finance_verification_allocations" x JOIN "finance_bills" b ON b.id = x.bill_id
          WHERE b."status" = 'CANCELLED' AND x.active = TRUE)
      + (SELECT count(*) FROM "finance_netting_allocations" x
          JOIN "finance_bills" b ON b.id = x.bill_id
          JOIN "finance_nettings" n ON n.id = x.netting_id
          WHERE b."status" = 'CANCELLED' AND (x.active = TRUE OR n."status" = 'DRAFT'))
    INTO conflict_count;
    IF conflict_count > 0 THEN
        RAISE EXCEPTION '存量已取消账单仍存在有效发票、免票、核销或对冲关联：%，需先经财务链路回退后再迁移', conflict_count;
    END IF;
END $$;

DELETE FROM "finance_invoice_fee_allocations"
WHERE "bill_line_id" IN (
        SELECT l.id FROM "finance_bill_lines" l
        JOIN "finance_bills" b ON b.id = l.bill_id
        WHERE b."status" = 'CANCELLED')
   OR "invoice_bill_id" IN (
        SELECT x.id FROM "finance_invoice_bills" x
        JOIN "finance_bills" b ON b.id = x.bill_id
        WHERE b."status" = 'CANCELLED');

DELETE FROM "finance_invoice_bills"
WHERE "bill_id" IN (SELECT id FROM "finance_bills" WHERE "status" = 'CANCELLED');

DELETE FROM "finance_invoice_exemptions"
WHERE "bill_id" IN (SELECT id FROM "finance_bills" WHERE "status" = 'CANCELLED');

DELETE FROM "finance_verification_allocations"
WHERE "bill_id" IN (SELECT id FROM "finance_bills" WHERE "status" = 'CANCELLED');

DELETE FROM "finance_netting_allocations"
WHERE "bill_id" IN (SELECT id FROM "finance_bills" WHERE "status" = 'CANCELLED');

DELETE FROM "finance_bill_lines"
WHERE "bill_id" IN (SELECT id FROM "finance_bills" WHERE "status" = 'CANCELLED');

DELETE FROM "finance_bills" WHERE "status" = 'CANCELLED';

ALTER TABLE "finance_bills" DROP COLUMN "cancelled_at";
ALTER TABLE "finance_bills" DROP COLUMN "cancelled_by";
ALTER TABLE "finance_bills" DROP COLUMN "cancellation_reason";

ALTER TABLE "finance_bills" DROP CONSTRAINT IF EXISTS "finance_bills_status_check";
ALTER TABLE "finance_bills" ADD CONSTRAINT "finance_bills_status_check" CHECK ("status" IN ('DRAFT', 'CONFIRMED'));
