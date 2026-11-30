-- PostgreSQL 的 numeric ROUND 在中点远离零。使用相同的精确 numeric 运算实现领域的八位银行家舍入。
CREATE FUNCTION finance_round_half_even_8(value numeric) RETURNS numeric
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
RETURN CASE
    WHEN abs(value - trunc(value, 8)) = 0.000000005
         AND mod(trunc(value * 100000000), 2) = 0
    THEN trunc(value, 8)
    ELSE round(value, 8)
END;

-- 历史中点可能按旧约束写入，且已被核销引用。固化当时的口径，保留原金额和分摊。
ALTER TABLE finance_cashflows ADD COLUMN legacy_half_away_base_amount boolean NOT NULL DEFAULT false;
UPDATE finance_cashflows
SET legacy_half_away_base_amount = true
WHERE base_amount <> finance_round_half_even_8(amount * exchange_rate);

ALTER TABLE finance_cashflows
    DROP CONSTRAINT finance_cashflows_base_amount_composition,
    ADD CONSTRAINT finance_cashflows_base_amount_composition CHECK (
        CASE WHEN legacy_half_away_base_amount THEN
            base_amount = round(amount * exchange_rate, 8)
            AND base_amount <> finance_round_half_even_8(amount * exchange_rate)
        ELSE base_amount = finance_round_half_even_8(amount * exchange_rate)
        END
    );
