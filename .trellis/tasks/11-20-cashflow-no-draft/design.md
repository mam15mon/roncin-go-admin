# 设计：收付款流水保存即生效与删除

## 契约（`server/api/finance/v1/settlement.proto`）

- 删除 `rpc ConfirmCashflow`、`rpc CancelCashflow` 及消息。
- 新增 `rpc DeleteCashflow`：`DELETE /api/v1/finance/cashflows/{id}?expectedVersion=`；权限
  `system.finance.cashflow.update`（组织范围）。
- `FinanceCashflowStatus`：只剩一个取值后无信息量，**推荐删除 `FinanceCashflow.status` 字段与整个枚举**
  （`status = 4` reserved），列表请求的状态筛选一并删除。审阅可选择只保留 `CONFIRMED`。
- `FinanceCashflow`：删除 `confirmed_at(19)`、`cancelled_at(20)`、`cancellation_reason(21)` 并 reserved
  （生效时间即 `created_at`，服务端无业务读取 `confirmed_at`）；`cancel_blocked_reason(31)` 改名
  `delete_blocked_reason`（同编号），新增 `bool can_delete`。
- `FinanceVerificationAllocation.cashflow_id` 改为 `optional`：失效分摊在流水删除后为空，展示用 `cashflow_no`。
- 新错误 `FINANCE_RESOURCE_DELETED`（父任务 D11 共用）。

## 领域层（`internal/biz/finance_cashflow.go`）

- 删除状态类型与常量（随契约推荐）、`Status`、`ConfirmedAt/By`、`CancelledAt/By`、`CancellationReason`；
  `CancelBlockedReason` → `DeleteBlockedReason`，新增 `CanDelete`。
- `Create` 写入即生效；幂等预查与唯一冲突回查前先查墓碑，命中返回 `ErrFinanceResourceDeleted`。新插入成功后，在同一写事务提交前复查墓碑，命中则整体回滚。
- 删除 `Confirm`、`Cancel`；新增 `Delete(ctx, org, actor, id, expectedVersion)`。
- `VerificationAllocation.CashflowID` 改为 `*uuid.UUID`（仅失效分摊可能为空）；使用处逐一核对。
- `finance_verification_shortfall.go:97-100`：去掉草稿判断与 `Confirm` 调用。
- 批量建账附带核销：`FinanceBillBatchOperationPermissions.ConfirmCashflows` 删除，
  `finance_bill_batch_operations.go:154` 只要求 `CreateCashflows`（及改汇率时的 `OverrideCashflowRate`）。

## 数据层

### 失效分摊快照与外键

- `schema/finance_verification_allocation.go`：`cashflow_id` 改 `Optional().Nillable()`，边改为非 Required，
  外键 `ON DELETE SET NULL`（`entsql.OnDelete(entsql.SetNull)`）。字段保持 `Immutable`（由数据库置空，不经 Ent 更新）。
- 新增内部不可变 UUID `original_cashflow_id`，建分摊时与 `cashflow_id` 同时写原流水 ID，迁移从尚未置空的
  外键回填后设为非空。用于核销创建意图比较和来源指纹；详情仍只返回可跳转的可空 `cashflow_id` 与原流水号快照。
- 新增 CHECK：`active = false OR cashflow_id IS NOT NULL`。即使并发产生有效分摊，删除流水时 SET NULL 违反
  CHECK，整个删除事务回滚，不会把有效分摊变成无主。
- 唯一索引 `verification_allocation_pair_unique(verification_id, cashflow_id, bill_id)` 在 PostgreSQL 中允许多个
  NULL，失效快照不冲突；实施时确认业务不依赖该索引对失效行去重。
- 读取侧：核销详情、核销列表关键字（`CashflowNoContainsFold` 已用快照）、结算重放事件加载、提成来源指纹
  均保留历史快照或按空值安全读取。核销 `sameVerificationIntent` 和提成来源指纹使用原流水 ID，
  使普通核销反转且流水删除后，同键同载荷仍能重放历史核销，同键不同载荷仍冲突。
- 补差额核销原组合键若命中已删除的派生流水，按 D11 返回 `FINANCE_RESOURCE_DELETED`；保留原核销单，禁止重建
  差额流水。合法的新核销操作使用新键，通过既有余额与权限校验。

### 删除（`data/finance_cashflow.go`）

单个 `WithTx`：

1. `ForUpdate` 锁流水，比对版本（409）；
2. `ForShare` 查询 `cashflow_id = id AND active = true` 的核销分摊，存在返回
   `FINANCE_CASHFLOW_DELETE_BLOCKED`（元数据带核销单号）；
3. 删除流水（数据库把失效分摊的 `cashflow_id` 置空）；
4. 写墓碑（`resource_type=CASHFLOW`、幂等键、流水号）与 `finance.cashflow.delete` 审计。

### 服务端权限

- `service/settlement.go` CreateCashflow：`cashflow.create`（不变）。
- `service/settlement_verification.go:170-180` 补差额：只校验 `cashflow.create`。
- `service/settlement_bill_operations.go:111`：删除 `ConfirmCashflows`。

### 其他清理

- 去掉 `cash.Status*` 全部引用：`finance_cashflow.go`（Create、transition、列表筛选、`cashflowToBiz`）、
  `finance_verification.go:145`（候选）、`:297`（分配校验）、`finance_report_cashflow.go:15`（原生 SQL 条件）；
  统计汇总中的状态条件同步。
- `server/cmd/sync-dev/main.go:1481, 1626`：去掉 `SetStatus`。
- 测试夹具中构造 DRAFT/CANCELLED 流水的用例改写或删除（如 `finance_report_integration_test.go:124-129`）。

## Ent Schema 与迁移

- `schema/finance_cashflow.go`：删除 `status`（随契约推荐）、`confirmed_at/by`、`cancelled_at/by`、
  `cancellation_reason` 及 `confirmed_by_user`、`cancelled_by_user` 边；`user.go` 去反向边。
- 复用对冲子任务已交付的墓碑表（父任务 D11）。
- 新迁移 `<链尾时间>_finance_cashflow_no_draft.sql`（单事务）：
  1. 断言不存在 `status IN ('DRAFT','CANCELLED')` 流水；若存在，须用户授权后改为删除（其有效分摊存在则 `RAISE EXCEPTION`）；
  2. 删除状态、确认/取消相关 CHECK、外键、列及涉及 `status` 的索引；
  3. 新增并回填 `original_cashflow_id`；随后分摊 `cashflow_id` 去 `NOT NULL`，外键改 `ON DELETE SET NULL`，
     新增有效分摊非空 CHECK。
  先在开发库核对实际约束与索引名。

## 前端

- `web/src/pages/finance/cashflows/index.tsx`：
  - 新增弹窗按钮「保存」，成功提示「流水已保存并生效」；表单展示折本币金额与汇率。
  - 操作列「删除」（`AsyncPopconfirm`，不填原因），按 `canDelete` 置灰、悬停 `deleteBlockedReason`。
  - 状态列与状态筛选删除；统计卡标题去掉「已确认」。
  - 收到 `FINANCE_RESOURCE_DELETED` 时清除该意图的幂等键映射并提示。
- `ledgerExport.ts`：去掉状态列与映射。
- 核销详情：分摊流水号读快照，`cashflowId` 为空时不提供跳转。
- 补差额、建账附带核销的权限门控改为只看 `cashflow.create`。

## 规范同步

`glossary.md`（资金流水、核销、财务报表条）、`finance-reports.md`、`finance-ledger-snapshots.md`、
`error-catalog.md`、`cashflow-create-idempotency.md`（新增「删除后原键返回已删除」）、`database-guidelines.md`
（失效快照 SET NULL 模式）。
