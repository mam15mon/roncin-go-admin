-- 退役未接入费用写入的修改开关。保留每家公司的信用额度策略、版本及操作人。
ALTER TABLE finance_custom_settings
    DROP COLUMN billed_fee_edit_enabled,
    DROP COLUMN billed_fee_name_editable,
    DROP COLUMN billed_fee_currency_editable,
    DROP COLUMN billed_fee_exchange_rate_editable,
    DROP COLUMN billed_fee_quantity_editable,
    DROP COLUMN billed_fee_unit_price_editable,
    DROP COLUMN billed_fee_tax_rate_editable;
