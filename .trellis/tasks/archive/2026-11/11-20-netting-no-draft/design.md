# 设计：对冲提交即生效与删除

## 共用规则：同账单结算后进先出（K2）

核销与对冲共用判定（本任务与 `11-20-verification-delete` 谁先实施谁建立，另一方复用）：

```go
// biz：LaterSettlementBlockers 返回在给定账单上晚于 (at, id) 的结算单号，用于删除阻断与原因投影。
// data：latestSettlementsOnBills(ctx, client, billIDs) 一次查询核销分摊与对冲分摊，
//       按 (生效时间, 来源 ID) 排序，取每张账单最晚的结算。
```

- **顺序键与结算投影完全同一套**：删除判定与 `ProjectFinanceBillLineSettlements` 共用一个比较函数
  `biz.CompareFinanceSettlementEvents`（从 `biz/finance_settlement_projection.go:83` 的排序中抽出）：
  （生效时间，来源类型，来源 ID，分摊 ID）。不另写「创建时间 + UUID」的排序，避免把投影里排在中间的单据当成最后一笔。
- **生效时间**：对冲 `confirmed_at` 改名 `effective_at` 并保留存量值（存量对冲仍按原确认时间排序）；新对冲写创建事务时间。
  核销沿用 `created_at`。投影与删除判定都读这两个字段。
- 去掉反冲后投影不再有反转事件；`ReversedAt` 相关分支随状态一起删除。
- 只能删除每张相关账单上最晚的那笔结算，因此删除不会改变更早结算在账单行上的归属，无需重放比较。
- 写入时在锁内重新判定；列表投影同口径批量计算（一次查询本页对冲涉及账单的最晚结算）。

## 契约（`server/api/finance/v1/settlement.proto`）

- 删除 `rpc ConfirmNetting`、`rpc CancelNetting`、`rpc ReverseNetting` 及消息。
- 保留 `rpc PreviewNetting`、`rpc CreateNetting`；响应返回已生效对冲。
- 新增 `rpc DeleteNetting`：`DELETE /api/v1/finance/nettings/{id}?expectedVersion=`；权限 `system.finance.netting.delete`。
- 删除 `FinanceNettingStatus` 枚举与 `FinanceNetting.status(3)`；`confirmed_at(15)` 改名 `effective_at`（同编号）；删除 `cancelled_at(16)`、
  `cancellation_reason(17)`、`reversed_at(18)`、`reversal_reason(19)` 并 reserved；新增 `can_delete`、`delete_blocked_reason`。
  `FinanceNettingAllocation.active` 删除并 reserved。列表状态筛选删除。
- 批量建账预览（NETTING 模式）每组返回 `netting_amount`、`available_after_netting`（按 `groupKey`）。
- 权限清单：删 `FinanceNettingConfirm`；`FinanceNettingReverse` 改名 `FinanceNettingDelete`（`system.finance.netting.delete`）；
  `pnpm run generate:permission-keys`。迁移后权限同步自动删除清单外权限码（`data/permission_manifest_sync.go:82`），
  原 reverse 权限的角色授予需在迁移中迁到 delete。

## 领域层（`internal/biz/finance_netting.go`）

- 删除状态类型与常量、`Confirm`、`Cancel`、`Reverse`；新增 `Delete(ctx, orgIDs, actorID, id, expectedVersion)`。
- `Create` 与 `planBatchFinanceNettings` 直接生成生效对冲；本位币按建账时已固定的账单汇率计算。
- `ValidateFinanceNettingConfirmation` 改名 `ValidateFinanceNettingActivation`，口径不变。
- 删除阻断复用 `LaterSettlementBlockers`。

## 数据层

### 生效内核（两条创建路径共用）

`activateFinanceNettings` 在创建事务内执行：

1. `LockNettingBills` 按主键排序锁定参与账单；在插入本次分摊前，用锁内已有核销/对冲余额执行
   `ValidateFinanceNettingActivation`（批量路径先写账单与明细，再校验待持久化分摊）；
2. 插入对冲与分摊；
3. `validateFinanceCorrectionCoverages(billIDs)`；
4. 写 `finance.netting.create` 审计。

提成已在前置任务中解耦，不再调用任何提成重算；原 `NETTING_CONFIRM` 缺来源导致回滚的缺陷随之消失。

### 批量建账（`data/finance_bill_batch.go`）

- 对冲写入并生效在附带发票登记、核销之前；核销余额校验（`finance_verification.go:283` 起计入对冲分摊）
  因此按抵扣后余额执行。
- 预览与写入共用同一规划函数：同方向按稳定 `groupKey` 排序分配，账单 UUID 不参与排序；预览按 `groupKey` 返回金额，
  写入在锁内复核分组令牌后映射到最终账单 ID。独立 `CreateNetting` 仍按已有账单主键分配。
- 批次回放只返回仍存在的账单与对冲（沿用账单硬删除先例），不补建已删除对冲。

### 服务端权限

- `service/settlement_bill.go:340` 起：NETTING 模式在已解析目标公司上追加校验 `access.FinanceNettingCreate`。
- `CreateNetting`：`netting.create`；`DeleteNetting`：`netting.delete`。

### 删除（`data/finance_netting.go`）

单个 `WithTx`：

1. `ForUpdate` 锁对冲，比对版本（409）；
2. 按主键排序锁定涉及账单；查询这些账单上的最晚结算，若有晚于本对冲的，返回
   `FINANCE_NETTING_DELETE_BLOCKED`（元数据带阻断单号）；
3. 删除分摊 → 对冲，核对行数；
4. `validateFinanceCorrectionCoverages(billIDs)`（删除后覆盖仍须成立，否则回滚并提示先删依赖的更正结算）；
5. 写 `finance.netting.delete` 审计（摘要见 PRD）。

### 其他清理

- `finance_bill_write.go:386-389, 485-487, 568-574`：去掉对冲状态与 `active` 分支；阻断文案「请先删除对冲 X」。
- 各处对冲状态与分摊 `active` 过滤逐一删除（`grep -rn 'nettingent.Status\|financenettingent.Status\|financenettingallocationent.Active' server/internal/data`），
  包括核销余额、账单投影、发票修订依赖、工作台、报表。

## Ent Schema 与迁移

- `schema/finance_netting.go`：`confirmed_at` 改名 `effective_at`（非空）；删除 `status`、`confirmed_by`、`cancelled_*`、`reversed_*` 字段与用户边；
  `schema/finance_netting_allocation.go` 删除 `active`；`user.go` 去反向边。
- 迁移 `<链尾时间>_finance_netting_no_draft.sql`（单事务）：
  1. 锁相关表后复核待删集合：空库无待删可继续；非空时只允许 `NT26090001`（同一 UUID、单号、组织、种子键、
     两条分摊的账单/方向/金额）与已授权的那张 `REVERSED` 对冲；任何额外记录或目标漂移 `RAISE EXCEPTION`；
  2. 按 ID 删除上述对冲的分摊与对冲，核对行数；
  3. 断言剩余分摊全部 `active = true`、剩余对冲 `confirmed_at` 非空，然后 `confirmed_at` 改名 `effective_at` 并设非空，
     删除 `active` 列、状态及其余确认/取消/反冲相关列、CHECK、外键；
  4. 把持有 `system.finance.netting.reverse` 的角色授予迁到 `system.finance.netting.delete`。
  以 `20261119100000_finance_bill_hard_delete.sql` 为范本，先用隔离库验证，再对开发库执行。

## 前端

- `web/src/pages/finance/nettings/index.tsx`：去掉状态列、状态筛选、确认/取消/反冲；操作列「删除」，按 `canDelete` 置灰
  + 悬停原因；二次确认不填原因；统计卡与 `ledgerExport.ts` 同步。
- `web/src/features/finance/bill-creation/`：NETTING 模式逐张展示「账单金额 / 对冲抵扣 / 可核销余额」；
  `billWorkbenchHelpers.ts:368` 的组合计校验改为按组、以预览返回的 `availableAfterNetting` 为上限；成功提示按实际返回生成。
- 账单详情/列表中对冲依赖文案改为「删除对冲」。

## 规范同步

`glossary.md`（对冲条）、`error-catalog.md`、`finance-ledger-snapshots.md`、`finance-bill-currency.md`、
`order-fee-correction.md`（清偿对冲直接生效、按后进先出撤销）、`database-guidelines.md`（结算后进先出删除规则）。
