# 技术设计

## 1. 账单状态（R1）

### 契约 `server/api/finance/v1/settlement.proto`

- 删除 `enum FinanceBillStatus`。
- `ListBillsRequest.status = 5` → `reserved 5; reserved "status";`。
- `FinanceBill.status = 4` → reserved；`confirmed_at = 18`、`confirmed_by = 19` → reserved。
  不新增 `created_by` 字段（前端不展示，YAGNI）。

### 领域与数据

- `biz/finance_bill_types.go`：删除 `FinanceBillStatus`、`FinanceBillDraft/Confirmed`、
  各结构体的 `Status`、`ConfirmedAt`；`ConfirmedBy` 改名 `CreatedBy`。
- 判断改写原则：原来「`status != CONFIRMED` 即拒绝/跳过」的分支全部删除，
  因为所有账单都已生效。涉及位置（实施时以 grep 为准）：
  - `biz/finance_bill.go:69,219,318-334,514,607-608`
  - `biz/finance_bill_progress.go:28-29,128,149`（函数签名去掉 `status` 参数）
  - `biz/finance_bill_batch.go:398,801`、`biz/finance_bill_fees.go:180`
  - `biz/finance_invoice_registration.go:414`、`biz/order_fee.go:111`
  - `data/finance_bill.go:59,81,116`、`data/finance_bill_business_status.go:28`
  - `data/finance_invoice_exemption.go:29`、`data/workbench.go:395,426`
  - `data/finance_report_aging.go:15`（原生 SQL `b.status='CONFIRMED'` 删除）
  - `service/settlement.go:141-155`、`service/settlement_bill.go:144,546`
- Ent schema `finance_bill.go`：删除 `status`、`confirmed_at`；`confirmed_by` → `created_by`，
  改为必填；边 `confirmed_by_user` → `created_by_user`，`user.go` 的反向边
  `confirmed_finance_bills` → `created_finance_bills`；索引
  `(organization_id, status, bill_date)` 改为 `(organization_id, bill_date)`。

## 2. 发票草稿（R2）

- proto：`FINANCE_INVOICE_STATUS_DRAFT = 1` → `reserved 1; reserved "FINANCE_INVOICE_STATUS_DRAFT";`。
- `biz/finance_invoice.go`：删除 `FinanceInvoiceDraft` 及筛选校验中的分支。
- 「有效发票」判断由 `StatusIn(DRAFT, ISSUED)` 改为 `StatusEQ(ISSUED)`：
  `data/finance_invoice_exemption.go:47`、`data/fee_protected_fact.go:68,104`、
  `data/finance_bill_credit.go:24,40`（原生 SQL 与注释）。
- 删除账单时，活动的已开具发票仍是下游依赖。阻断提示为「处理关联发票」并带发票登记号。
- `service/settlement.go:168`：删除 DRAFT 映射。
- Ent schema `finance_invoice.go`：枚举去掉 `DRAFT`，默认值改为 `ISSUED`。
- 前端：`invoiceConstants.ts` 删除草稿标签与 `invoiceDraftCancel*` 文案；
  `InvoiceCancelModal.tsx` 只保留作废确认；`invoices/index.tsx:310,393,524`、
  `InvoiceDetailModal.tsx:117,176` 去掉草稿分支与 `?? DRAFT` 兜底（缺失状态按
  契约错误显式处理，不再静默当草稿）。

## 3. 已建账费用修改开关（R3）

- proto：删除 `GetBilledFeeEditPolicy`、`UpdateBilledFeeEditPolicy` 两个 RPC 及其
  请求/响应消息、`BilledFeeEditPolicy`、`enum BilledFeeEditableField`。
- `biz/finance_custom_setting.go`：删除策略类型、字段常量、`Allows`、用例方法、
  仓储接口方法、`ErrBilledFeeEditDisabled`、`ErrBilledFeeBillLocked`、`ErrBilledFeeCurrencyConflict`。
  保留 `ErrBilledFeeFieldForbidden`（`data/order_fee.go:740` 仍用于
  「已建账费用不可修改结算单位」）。
- `biz/order_fee.go`：删除 `ValidateBilledFeeUpdate`、`BilledFeeBillContext`、
  仓储接口 `BilledBillContext`；`data/order_fee.go:107-123` 删除对应实现。
- `data/finance_custom_setting.go`、`service/settlement_fee_ledger.go`：删除策略读写。
- Ent schema `finance_custom_setting.go`：删除 7 个 `billed_fee_*` 列，保留
  `credit_limit_selection_allowed`、`version`、`updated_by`。
- `internal/access/manifest.go:227`：`FinanceBillConfigure` 名称与说明改为
  「配置公司信用额度策略 / 维护信用额度管控策略」，权限码不变（仍被信用额度
  策略 RPC 使用）；执行 `pnpm run generate:permission-keys`。
- 前端 `CustomSettingsPanel.tsx`：删除已建账费用修改卡片、查询与提交逻辑，
  `PolicyWithUpdater` 只剩信用额度策略；同步改测试。
- `enums.generated.ts` 由生成器更新。

## 4. 正式 SQL 迁移

三组各自提交对应迁移。发票和账单在各自的迁移事务中先锁表再校验旧数据；开发演示数据直接按新契约写入已知操作人。

```sql
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM finance_bills WHERE status <> 'CONFIRMED') THEN
    RAISE EXCEPTION '存在非已确认账单，停止迁移';
  END IF;
  IF EXISTS (SELECT 1 FROM finance_bills WHERE confirmed_by IS NULL) THEN
    RAISE EXCEPTION '存在缺少建账人的账单，停止迁移';
  END IF;
  IF EXISTS (SELECT 1 FROM finance_invoices WHERE status = 'DRAFT') THEN
    RAISE EXCEPTION '存在草稿发票，停止迁移';
  END IF;
END $$;
-- 账单：删状态与确认时间，确认人改名为建账人
-- 发票：枚举 CHECK 约束去掉 DRAFT，默认值改 ISSUED
-- finance_custom_settings：删除 7 个 billed_fee_* 列
```

具体约束名、索引名、外键名以 Ent 生成的期望 Schema 与现有迁移为准。用隔离 PostgreSQL 验证空库完整迁移、已有有效数据升级和异常数据原子回滚。

## 5. 风险与取舍

- 删除 `status` 判断前提是「所有账单都已生效」，迁移断言兜底；若断言失败说明
  存在异常数据，需人工确认，不自动修复。
- `CalculateOverdueDays`、`ResolveFinanceBillBusinessStatus` 等函数签名变化会波及
  测试，按编译错误逐个收敛，不保留兼容参数。
- 不兼容旧接口：契约字段直接 reserved，前端一次性同步。
