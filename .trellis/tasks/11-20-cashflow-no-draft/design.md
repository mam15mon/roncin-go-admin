# 设计：收付款流水保存即生效与删除

## 契约（`server/api/finance/v1/settlement.proto`）

- 删除 `rpc ConfirmCashflow`、`rpc CancelCashflow` 及消息。
- 新增 `rpc DeleteCashflow`：`DELETE /api/v1/finance/cashflows/{id}?expectedVersion=`；权限 `system.finance.cashflow.update`。
- 删除 `FinanceCashflowStatus` 枚举与 `FinanceCashflow.status(4)`（只剩一个取值，无信息量），列表请求的状态筛选删除。
- `FinanceCashflow`：删除 `confirmed_at(19)`、`cancelled_at(20)`、`cancellation_reason(21)` 并 reserved；
  `cancel_blocked_reason(31)` 改名 `delete_blocked_reason`（同编号），新增 `bool can_delete`。
- 核销分摊结构不变（流水删除前提是没有分摊引用它）。

## 领域层（`internal/biz/finance_cashflow.go`）

- 删除状态类型与常量、`Status`、`ConfirmedAt/By`、`CancelledAt/By`、`CancellationReason`；
  `CancelBlockedReason` → `DeleteBlockedReason`，新增 `CanDelete`。
- `Create` 写入即生效；删除 `Confirm`、`Cancel`；新增 `Delete(ctx, org, actor, id, expectedVersion)`。
- `finance_verification_shortfall.go:97-100`：去掉草稿判断与 `Confirm` 调用。
- 批量建账附带核销：删除 `FinanceBillBatchOperationPermissions.ConfirmCashflows`，
  `finance_bill_batch_operations.go:154` 只要求 `CreateCashflows`（改汇率时另需 `OverrideCashflowRate`）。

## 数据层

### 删除（`data/finance_cashflow.go`）

单个 `WithTx`：

1. `ForUpdate` 锁流水，比对版本（409）；
2. 查询引用该流水的核销分摊（`ForShare`）；存在则返回 `FINANCE_CASHFLOW_DELETE_BLOCKED`（元数据带核销单号）；
3. 删除流水，核对行数；
4. 写 `finance.cashflow.delete` 审计（摘要见 PRD）。

核销创建对流水 `ForUpdate`（`LockCashflows`），与第 1 步互斥，不存在「删除时新分摊插入」的竞争。

### 能力投影

列表一次查询本页流水被引用的核销单号，生成 `can_delete` 与原因，与写入同一判定。

### 服务端权限

- `service/settlement.go` CreateCashflow：`cashflow.create`（不变）。
- `service/settlement_verification.go:170-180` 补差额：只校验 `cashflow.create`。
- `service/settlement_bill_operations.go:111`：删除 `ConfirmCashflows`。

### 其他清理

- 去掉 `cash.Status*` 全部引用：`finance_cashflow.go`（Create、transition、列表筛选、`cashflowToBiz`）、
  `finance_verification.go:145`（候选）、`:297`（分配校验）、`finance_report_cashflow.go:15`（原生 SQL `status='CONFIRMED'`）；
  统计汇总中的状态条件同步。
- `server/cmd/sync-dev/main.go:1481, 1626`：去掉 `SetStatus`。
- 测试夹具中构造 DRAFT/CANCELLED 流水的用例改写或删除（如 `finance_report_integration_test.go:124-129`）。

## Ent Schema 与迁移

- `schema/finance_cashflow.go`：删除 `status`、`confirmed_at/by`、`cancelled_at/by`、`cancellation_reason`
  及 `confirmed_by_user`、`cancelled_by_user` 边；`user.go` 去反向边。
- 迁移 `<链尾时间>_finance_cashflow_no_draft.sql`（单事务）：
  1. 断言不存在 `status <> 'CONFIRMED'` 的流水，否则 `RAISE EXCEPTION`；
  2. 删除状态、确认/取消相关 CHECK、外键、列及涉及 `status` 的索引。
  先在开发库核对约束与索引名。

## 前端

- `web/src/pages/finance/cashflows/index.tsx`：
  - 新增弹窗按钮「保存」，成功提示「流水已保存并生效」；表单展示折本币金额与汇率。
  - 操作列「删除」（`AsyncPopconfirm`，不填原因），按 `canDelete` 置灰，悬停 `deleteBlockedReason`。
  - 状态列与状态筛选删除；统计卡标题去掉「已确认」。
- `ledgerExport.ts`：去掉状态列与映射。
- 补差额、建账附带核销的权限门控改为只看 `cashflow.create`。
- `cashflow-create-idempotency.md` 契约不变（未知结果保留意图键）；不新增「已删除」错误处理。

## 规范同步

`glossary.md`（资金流水、财务报表条「只读确认流水」）、`finance-reports.md`、`finance-ledger-snapshots.md`、`error-catalog.md`。
