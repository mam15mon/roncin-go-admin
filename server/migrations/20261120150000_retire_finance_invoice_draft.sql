-- 登记发票直接生效。遇到旧草稿时停止迁移，避免把未登记的票当成真实票据。
LOCK TABLE finance_invoices IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM finance_invoices WHERE status = 'DRAFT') THEN
        RAISE EXCEPTION '存在草稿发票，停止迁移';
    END IF;
END $$;

ALTER TABLE finance_invoices
    ALTER COLUMN status SET DEFAULT 'ISSUED',
    DROP CONSTRAINT finance_invoices_status_check,
    DROP CONSTRAINT finance_invoices_issue_consistency,
    DROP CONSTRAINT finance_invoices_exchange_snapshot_consistency,
    ADD CONSTRAINT finance_invoices_status_check CHECK (status IN ('ISSUED', 'CANCELLED', 'RED_FLUSHED')),
    ADD CONSTRAINT finance_invoices_issue_consistency CHECK (
        (tax_invoice_no IS NULL AND invoice_date IS NULL AND issued_at IS NULL AND issued_by IS NULL)
        OR (tax_invoice_no IS NOT NULL AND invoice_date IS NOT NULL AND issued_at IS NOT NULL AND issued_by IS NOT NULL)
    ),
    ADD CONSTRAINT finance_invoices_exchange_snapshot_consistency CHECK (
        (status = 'CANCELLED' AND exchange_rate IS NULL AND exchange_rate_source IS NULL AND exchange_rate_date IS NULL AND base_currency_amount IS NULL)
        OR (exchange_rate IS NOT NULL AND exchange_rate_source IS NOT NULL AND exchange_rate_date IS NOT NULL
            AND (exchange_rate_source = 'DERIVED' OR base_currency_amount = ROUND(total_amount * exchange_rate, 8)))
    );
