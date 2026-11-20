# 设计：收付款流水保存即生效与删除

## 契约（`server/api/finance/v1/settlement.proto`）

- 删除 `rpc ConfirmCashflow`、`rpc CancelCashflow` 及消息。
- 新增 `rpc DeleteCashflow`：`DELETE /api/v1/finance/cashflows/{id}?expectedVersion=`；权限复用
  `system.finance.cashflow.update`（组织范围）。审阅可选择改用新权限码 `cashflow.delete`，当前推荐不新增。
- `FinanceCashflowStatus`：删除 `DRAFT = 1`、`CANCELLED = 3` 并 reserved。只剩一个取值后该字段已无信息量，
  **推荐直接删除 `FinanceCashflow.status` 字段与整个枚举**（`status = 4` reserved），列表请求的状态筛选
  一并删除。审阅若希望为将来保留，可只保留 `CONFIRMED`。
- `FinanceCashflow`：删除 `confirmed_at(19)`、`cancelled_at(20)`、`cancellation_reason(21)` 并 reserved
  （生效时间即 `created_at`；服务端无业务读取 `confirmed_at`）；`cancel_blocked_reason(31)` 改名
  `delete_blocked_reason`（同编号），新增 `bool can_delete`。
- `CreateCashflowResponse` 返回已生效流水，结构不变。

## 领域层（`internal/biz/finance_cashflow.go`）

- 删除 `FinanceCashflowStatus` 类型与常量（随契约推荐），`Status` 字段、`ConfirmedAt/By`、
  `CancelledAt/By`、`CancellationReason` 删除；`CancelBlockedReason` → `DeleteBlockedReason`，新增 `CanDelete`。
- `Create` 写入即生效；删除 `Confirm`、`Cancel`；新增 `Delete(ctx, org, actor, id, expectedVersion)`。
- 仓储接口同步：`Confirm/Cancel` → `Delete`。
- `finance_verification_shortfall.go:97-100`：删除对草稿状态的判断与 `Confirm` 调用。
- 列表筛选去掉 `Status`。

## 数据层

### 删除（`data/finance_cashflow.go`）

单个 `WithTx`：

1. `ForUpdate` 锁流水，比对版本（409）；
2. 查询 `finance_verification_allocations` 中 `cashflow_id = id AND active = true`，存在则返回
   `FINANCE_CASHFLOW_DELETE_BLOCKED`（元数据带核销单号）；
3. 删除 `cashflow_id = id AND active = false` 的核销分摊，再删除流水；核对删除行数；
4. 写 `finance.cashflow.delete` 审计（流水号、组织、操作人）。

**审阅重点**：已反核销核销单的分摊被删后，该核销单详情的分摊列表会缺少这笔流水。账单硬删除已采用
同一取舍（`11-19-bill-hard-delete`）。另需确认：提成来源指纹（`finance_commission_calculation.go:313`
把分摊 `cashflow_id` 计入指纹）只在已反核销来源上受影响，而已反核销来源的提成已被取消/追回，不再重算；
实施时用集成测试覆盖「反核销后删流水，相关提成详情仍可读」。

### 其他清理

- `cash.StatusDRAFT`、`StatusCONFIRMED`、`StatusCANCELLED` 引用全部去掉：
  `finance_cashflow.go`（Create、transition、列表筛选、`cashflowToBiz`）、
  `finance_verification.go:145`（候选不再按状态过滤）、`:297`（分配校验去掉流水状态条件）、
  `finance_report_cashflow.go:15`（原生 SQL `status='CONFIRMED'` 删除）。
- 统计卡「已确认收款折本币」等汇总改为全部流水（`finance_ledger_summary.go` 若有状态条件同步）。
- `server/cmd/sync-dev/main.go:1481, 1626`：去掉 `SetStatus`。
- 测试夹具中构造 `StatusDRAFT/CANCELLED` 流水的用例改写或删除（如 `finance_report_integration_test.go:124-129`）。

## Ent Schema 与迁移

- `schema/finance_cashflow.go`：删除 `status` 字段（随契约推荐）、`confirmed_at/by`、
  `cancelled_at/by`、`cancellation_reason` 及 `confirmed_by_user`、`cancelled_by_user` 边；`user.go` 去反向边。
- 新迁移 `<链尾时间>_finance_cashflow_no_draft.sql`（单事务）：
  1. 断言或删除 `status IN ('DRAFT','CANCELLED')` 的流水（先删其已失效核销分摊；若存在有效分摊则
     `RAISE EXCEPTION`）；
  2. 删除状态 CHECK、确认/取消相关 CHECK、外键、列及涉及 `status` 的索引。
  先在开发库核对实际约束与索引名。

## 前端

- `web/src/pages/finance/cashflows/index.tsx`：
  - 新增弹窗按钮「保存」，提交成功提示「流水已保存并生效」；表单显示折本币金额与汇率（若已有则仅调整文案）。
  - 操作列：去掉「确认」「取消」，改为「删除」（`AsyncPopconfirm`，不填原因），按 `canDelete` 置灰，
    悬停 `deleteBlockedReason`。
  - 状态列与状态筛选删除；统计卡标题去掉「已确认」。
- `ledgerExport.ts`：去掉状态列与映射。
- 核销页补差额弹窗文案中若提到「确认流水」同步修改。
- 前端规范 `cashflow-create-idempotency.md` 中若描述「创建草稿」同步。

## 规范同步

`glossary.md`（资金流水条、财务报表条「只读确认流水」）、`finance-reports.md`、
`finance-ledger-snapshots.md`、`error-catalog.md`、`cashflow-create-idempotency.md`。
