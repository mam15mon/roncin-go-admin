-- 账单行继承来源费用汇率与本位币快照；账单头汇率为一致行快照或加权参考汇率（DERIVED）。
ALTER TABLE "finance_bills"
  DROP CONSTRAINT "finance_bills_base_amount_composition",
  ALTER COLUMN "exchange_rate_date" DROP NOT NULL;

ALTER TABLE "finance_bill_lines"
  ADD COLUMN "exchange_rate_source" character varying NULL,
  ADD COLUMN "exchange_rate_date" character varying(10) NULL,
  ADD COLUMN "exchange_rate_setting_id" uuid NULL,
  ADD CONSTRAINT "finance_bill_lines_exchange_rate_positive" CHECK ("exchange_rate" > 0),
  ADD CONSTRAINT "finance_bill_lines_exchange_rate_source_check"
    CHECK ("exchange_rate_source" IS NULL OR "exchange_rate_source" IN ('SYSTEM', 'MANUAL', 'DERIVED', 'WEEKLY', 'INHERITED_LAST_WEEK', 'BOC_SYNC')),
  ADD CONSTRAINT "finance_bill_lines_exchange_rate_setting_fk"
    FOREIGN KEY ("exchange_rate_setting_id") REFERENCES "exchange_rate_settings" ("id") ON DELETE NO ACTION;

CREATE INDEX "finance_bill_lines_exchange_rate_setting_id"
  ON "finance_bill_lines" ("exchange_rate_setting_id");

WITH src AS (
  SELECT l.id,
         COALESCE(f.exchange_rate_source, b.exchange_rate_source) AS rate_source,
         COALESCE(NULLIF(f.exchange_rate_date, ''), b.exchange_rate_date) AS rate_date,
         COALESCE(f.exchange_rate_setting_id, b.exchange_rate_setting_id) AS rate_setting_id
  FROM "finance_bill_lines" l
  JOIN "finance_bills" b ON b.id = l.bill_id
  LEFT JOIN "order_fees" f ON f.id = l.order_fee_id
)
UPDATE "finance_bill_lines" l
SET "exchange_rate_source" = src.rate_source,
    "exchange_rate_date" = src.rate_date,
    "exchange_rate_setting_id" = src.rate_setting_id
FROM src
WHERE l.id = src.id AND l.exchange_rate_source IS NULL;
