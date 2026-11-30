ALTER TABLE finance_invoice_fee_allocations ADD COLUMN base_currency_amount numeric(28,8);

-- 先回填旧版逐笔折算的金额。旧版 Go 除法先保留十六位，再做八位银行家舍入。
UPDATE finance_invoice_fee_allocations AS allocation
SET base_currency_amount = CASE WHEN allocation.amount = line.total_amount THEN line.base_currency_amount
    ELSE finance_round_half_even_8(round(line.base_currency_amount * allocation.amount / line.total_amount, 16))
    END
FROM finance_bill_lines AS line
WHERE allocation.bill_line_id = line.id;

ALTER TABLE finance_invoice_fee_allocations
    ALTER COLUMN base_currency_amount SET NOT NULL,
    ALTER COLUMN base_currency_amount SET DEFAULT 0,
    ADD CONSTRAINT finance_invoice_fee_allocation_base_nonnegative CHECK (base_currency_amount >= 0);

-- 极小原币多笔分摊允许个别发票本位币为零。混合来源的此类发票派生汇率为零。
ALTER TABLE finance_invoices
    DROP CONSTRAINT finance_invoices_exchange_rate_positive,
    ADD CONSTRAINT finance_invoices_exchange_rate_positive CHECK (
        exchange_rate IS NULL OR exchange_rate > 0
        OR (exchange_rate = 0 AND exchange_rate_source = 'DERIVED' AND base_currency_amount = 0)
    );

-- 逐笔独立舍入可能让现有活动分配超出本位币余额，或让已开齐的费用仍留本位币尾差。
-- 只纠正这些活动费用的分摊与受影响的发票头，原币、税额、已失效关联和修订记录均保留。
CREATE TEMP TABLE finance_invoice_fee_base_corrections ON COMMIT DROP AS
WITH active_allocations AS (
    SELECT a.id, a.invoice_id, a.bill_line_id, a.amount, a.base_currency_amount, l.created_at
    FROM finance_invoice_fee_allocations a
    JOIN finance_invoice_bills l ON l.id = a.invoice_bill_id
    JOIN finance_invoices i ON i.id = l.invoice_id
    WHERE l.active AND i.status = 'ISSUED'
), mismatched_lines AS (
    SELECT a.bill_line_id, line.total_amount, line.base_currency_amount
    FROM active_allocations a
    JOIN finance_bill_lines line ON line.id = a.bill_line_id
    GROUP BY a.bill_line_id, line.total_amount, line.base_currency_amount
    HAVING sum(a.base_currency_amount) > line.base_currency_amount
        OR (sum(a.amount) = line.total_amount AND sum(a.base_currency_amount) <> line.base_currency_amount)
), cumulative AS (
    SELECT a.id, a.invoice_id, a.bill_line_id, a.created_at, line.total_amount,
        sum(a.amount) OVER (PARTITION BY a.bill_line_id ORDER BY a.created_at, a.id ROWS UNBOUNDED PRECEDING)
            * line.base_currency_amount * 100000000 AS numerator
    FROM active_allocations a
    JOIN mismatched_lines line ON line.bill_line_id = a.bill_line_id
), units AS (
    SELECT *, div(numerator, total_amount) AS whole_units, mod(numerator, total_amount) * 2 AS doubled_remainder
    FROM cumulative
), rounded AS (
    SELECT id, invoice_id, bill_line_id, created_at,
        whole_units + CASE WHEN doubled_remainder > total_amount
            OR (doubled_remainder = total_amount AND mod(whole_units, 2) = 1) THEN 1 ELSE 0 END AS target_units
    FROM units
)
SELECT id, invoice_id,
    (target_units - lag(target_units, 1, 0::numeric) OVER (PARTITION BY bill_line_id ORDER BY created_at, id))
        * 0.00000001 AS base_currency_amount
FROM rounded;

UPDATE finance_invoice_fee_allocations a
SET base_currency_amount = correction.base_currency_amount
FROM finance_invoice_fee_base_corrections correction
WHERE a.id = correction.id AND a.base_currency_amount <> correction.base_currency_amount;

WITH totals AS (
    SELECT a.invoice_id, sum(a.base_currency_amount) AS base_currency_amount
    FROM finance_invoice_fee_allocations a
    JOIN finance_invoice_bills l ON l.id = a.invoice_bill_id AND l.active
    WHERE a.invoice_id IN (SELECT invoice_id FROM finance_invoice_fee_base_corrections)
    GROUP BY a.invoice_id
)
UPDATE finance_invoices i
SET base_currency_amount = totals.base_currency_amount,
    exchange_rate = CASE WHEN i.exchange_rate_source = 'DERIVED' THEN
        coalesce(nullif(finance_round_half_even_8(totals.base_currency_amount / i.total_amount / 10000) * 10000, 0),
            finance_round_half_even_8(totals.base_currency_amount / i.total_amount))
        ELSE i.exchange_rate END
FROM totals
WHERE i.id = totals.invoice_id AND i.base_currency_amount IS DISTINCT FROM totals.base_currency_amount;
