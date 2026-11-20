# 设计：核销反核销改为删除

## 共用规则

「同账单结算后进先出」判定见 `11-20-netting-no-draft/design.md` 首节：与结算投影共用 `biz.CompareFinanceSettlementEvents`
（生效时间，来源类型，来源 ID，分摊 ID）。核销生效时间为 `created_at`（`data/finance_settlement_projection.go:69`），
去掉反核销后投影不再读取 `ReversedAt`。

## 契约（`server/api/finance/v1/settlement.proto`）

- `rpc ReverseVerification` → `rpc DeleteVerification`：`DELETE /api/v1/finance/verifications/{id}?expectedVersion=`；
  权限 `system.finance.verification.delete`。
- 删除 `FinanceVerificationStatus` 枚举与 `FinanceVerification.status(3)`、`reversed_at(12)`、`reversal_reason(13)` 并 reserved；
  `FinanceVerificationAllocation.active(7)` 删除并 reserved；新增 `can_delete`、`delete_blocked_reason`。列表状态筛选删除。
- 权限清单 `FinanceVerificationReverse` 改名 `FinanceVerificationDelete`；`pnpm run generate:permission-keys`；
  迁移把原 reverse 的角色授予迁到 delete。

## 领域层

- 删除 `VerificationStatus`、`Reverse` 用例；新增 `Delete(ctx, orgIDs, actorID, id, expectedVersion)`；
  删除阻断复用 `LaterSettlementBlockers`。

## 数据层

### 删除（`data/finance_verification.go`）

单个 `WithTx`：

1. `ForUpdate` 锁核销单，比对版本（409）；
2. 按主键排序锁定涉及账单与流水（沿用创建路径的锁序：流水 → 账单，实施时以 `LockCashflows` 与创建事务为准）；
3. 查询涉及账单上的最晚结算，有晚于本核销的返回 `FINANCE_VERIFICATION_DELETE_BLOCKED`（元数据带单号）；
4. 删除分摊 → 核销单，核对行数；
5. `validateFinanceCorrectionCoverages(billIDs)`（删除后更正覆盖须仍成立，否则回滚）；
6. 写 `finance.verification.delete` 审计。

提成已在前置任务中解耦，删除不调用提成重算（原 `reconcileCommissionEconomicSource(... "VERIFICATION_REVERSE" ...)` 已随前置任务删除）。

### 其他清理

去掉核销状态与分摊 `active` 过滤：`finance_verification.go`（7 处）、`finance_settlement_projection.go`、`settlement.go`、
`fee_protected_fact.go`、`finance_cashflow.go`（已核销金额）、`workbench.go`，以及账单删除依赖
（`finance_bill_write.go` 中核销分支）、发票修订依赖（`finance_invoice_registration.go`）。
实施时 `grep -rn 'ver.Status\|alloc.ActiveEQ\|financeverificationallocation.*Active' server/internal/data` 逐一核对。

## Ent Schema 与迁移

- `schema/finance_verification.go`：删除 `status`、`reversed_at/by`、`reversal_reason` 与用户边；
  `schema/finance_verification_allocation.go`：删除 `active`，索引 `(cashflow_id, active)` 改为 `(cashflow_id)`；`user.go` 去反向边。
- 迁移 `<链尾时间>_finance_verification_delete.sql`（单事务）：
  1. 断言无 `status = 'REVERSED'` 核销、无 `active = false` 分摊，否则 `RAISE EXCEPTION`；
  2. 删除相关列、CHECK、外键、索引并重建新索引；
  3. 角色授予从 `system.finance.verification.reverse` 迁到 `system.finance.verification.delete`。

## 前端

- `web/src/pages/finance/verifications/index.tsx`：「反核销」改「删除」（`AsyncPopconfirm`，不填原因），按 `canDelete` 置灰、
  悬停原因；去掉状态列、状态筛选、分摊「有效」列；导出同步。
- 账单详情、发票修订、流水删除等提示文案中的「反核销」改「删除核销」。

## 规范同步

`glossary.md`（核销条「反核销只解除分配」改为删除口径）、`finance-ledger-snapshots.md`、`finance-bill-currency.md`、
`finance-invoice-registration.md`、`order-fee-correction.md`、`error-catalog.md`。
