-- 上线前切换月度累计：旧开发提成与申请数据不保留，业务结算记录保持。
DROP TABLE finance_commission_application_lines;
DELETE FROM finance_commission_applications;
ALTER TABLE finance_commission_applications RENAME COLUMN commission_count TO line_count;
DROP TABLE finance_commission_adjustments CASCADE;
DROP TABLE finance_commission_lines CASCADE;
DROP TABLE finance_commissions CASCADE;
ALTER TABLE finance_commission_applications DROP CONSTRAINT finance_commission_applications_status_check;
ALTER TABLE finance_commission_applications ADD CONSTRAINT finance_commission_applications_status_check CHECK (status IN ('PENDING_REVIEW','REJECTED','APPROVED','PAID'));
ALTER TABLE finance_commission_applications ADD COLUMN paid_at timestamptz NULL, ADD COLUMN paid_by uuid NULL;
CREATE TABLE finance_commission_manual_adjustments (
 id uuid PRIMARY KEY, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
 organization_id uuid NOT NULL, employee_id uuid NOT NULL, created_by uuid NOT NULL,
 idempotency_key varchar(128) NOT NULL,
 direction varchar NOT NULL CHECK(direction IN ('INCREASE','DECREASE')),
 amount numeric(28,8) NOT NULL CHECK(amount>0), base_currency varchar(3) NOT NULL, reason varchar(500) NOT NULL
);
CREATE UNIQUE INDEX financecommissionmanualadjustment_org_key ON finance_commission_manual_adjustments(organization_id,idempotency_key);
CREATE TABLE finance_commission_application_lines (
 id uuid PRIMARY KEY, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
 organization_id uuid NOT NULL REFERENCES organizations(id), employee_id uuid NOT NULL REFERENCES users(id),
 application_id uuid NOT NULL REFERENCES finance_commission_applications(id),
 line_type varchar NOT NULL CHECK(line_type IN ('ORDER','MANUAL')),
 order_id uuid NULL REFERENCES orders(id), order_no varchar NOT NULL DEFAULT '', personnel_role varchar NOT NULL DEFAULT '',
 manual_adjustment_id uuid NULL REFERENCES finance_commission_manual_adjustments(id),
 base_currency varchar(3) NOT NULL, rules_snapshot varchar NOT NULL DEFAULT '[]', manual_reason varchar NOT NULL DEFAULT '',
 commission_amount numeric(28,8) NOT NULL DEFAULT 0, cny_commission_amount numeric(28,8) NOT NULL DEFAULT 0,
 cny_exchange_rate numeric(28,8) NOT NULL DEFAULT 0, cumulative_amount numeric(28,8) NOT NULL DEFAULT 0,
 previously_applied_amount numeric(28,8) NOT NULL DEFAULT 0, receivable_snapshot numeric(28,8) NOT NULL DEFAULT 0,
 payable_snapshot numeric(28,8) NOT NULL DEFAULT 0, realized_revenue_snapshot numeric(28,8) NOT NULL DEFAULT 0,
 CONSTRAINT commission_application_line_kind CHECK ((line_type='ORDER' AND order_id IS NOT NULL AND manual_adjustment_id IS NULL) OR (line_type='MANUAL' AND order_id IS NULL AND manual_adjustment_id IS NOT NULL))
);
CREATE INDEX financecommissionapplicationline_order_lookup ON finance_commission_application_lines(organization_id,employee_id,personnel_role,order_id);
CREATE UNIQUE INDEX financecommissionapplicationline_manual_unique ON finance_commission_application_lines(manual_adjustment_id);
CREATE INDEX financecommissionapplicationline_application_id ON finance_commission_application_lines(application_id);
CREATE INDEX financecommissionapplicationline_order_id ON finance_commission_application_lines(order_id);

-- 删除已退役的冲减通知及对应待发送任务，其余通知继续使用原模板。
WITH retired AS (
    DELETE FROM notification_deliveries WHERE template = 'COMMISSION_DECREASE_SUGGESTED'
    RETURNING background_task_id
)
DELETE FROM background_tasks WHERE id IN (SELECT background_task_id FROM retired);

ALTER TABLE notification_deliveries DROP CONSTRAINT notification_deliveries_template_check;
ALTER TABLE notification_deliveries ADD CONSTRAINT notification_deliveries_template_check
    CHECK (template IN ('ORDER_PERSONNEL_ASSIGNED', 'USER_AUTHORIZED', 'DINGTALK_REGISTRATION_PENDING', 'DINGTALK_REGISTRATION_REJECTED', 'DINGTALK_INVITATION_ACTIVATED', 'EXCHANGE_RATE_WEEKLY_REMINDER', 'FEE_SUPPLEMENT_APPROVAL_PENDING', 'FEE_REVIEW_PENDING', 'FEE_REVIEW_RESULT'));
