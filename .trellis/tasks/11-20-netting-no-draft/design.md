# 设计：对冲提交即生效与删除

## 契约（`server/api/finance/v1/settlement.proto`）

- 删除 `rpc ConfirmNetting`、`rpc CancelNetting` 及其消息；`reserved` 对应字段不涉及（整条 RPC 删除）。
- D3：删除 `rpc PreviewNetting`、`rpc CreateNetting` 及其消息、`FinanceNettingPreview*` 消息
  （实施前再 `grep` 一次 `web/src` 确认无调用）。
- 新增 `rpc DeleteNetting`：`DELETE /api/v1/finance/nettings/{id}?expectedVersion=`，请求 `id`、
  `expected_version`；响应只含通用信封，不返回对冲单。权限复用 `system.finance.netting.reverse`
  （组织范围），不新增权限码。
- `FinanceNettingStatus`：删除 `DRAFT = 1`、`CANCELLED = 3` 并 `reserved 1, 3`；保留
  `CONFIRMED = 2`（界面「已生效」）、`REVERSED = 4`。
- `FinanceNetting`：删除 `cancelled_at(16)`、`cancellation_reason(17)` 并 reserved；新增
  `bool can_delete`、`string delete_blocked_reason`、`bool can_reverse`、`string reverse_blocked_reason`。
- `confirmed_at(15)` 保留，语义改为「生效时间」（= 创建事务时间）。理由：月度提成申请候选按
  `confirmed_at` 取对冲归属日期（`data/finance_commission_application_candidates.go:96-168`），保留可避免
  改动提成口径。审阅可选择改名为 `effective_at`，但须同步候选查询。
- 权限清单删除 `FinanceNettingConfirm`，运行 `pnpm run generate:permission-keys`；
  `cmd/migrate` 的权限同步会删除清单外权限码（`data/permission_manifest_sync.go:82`），迁移无需手工处理。

## 领域层（`internal/biz/finance_netting.go`）

- 删除 `FinanceNettingDraft`、`FinanceNettingCancelled`；列表状态筛选只接受 `CONFIRMED / REVERSED`。
- `planBatchFinanceNettings`：输出对冲直接为 `CONFIRMED`，带 `ConfirmedAt/By`；本位币金额按建账时
  已固定的账单汇率计算（与现 `Confirm` 重算结果相同）。
- 删除 `Confirm`、`Cancel` 用例与仓储接口；新增 `Delete(ctx, orgIDs, actorID, id, expectedVersion)`。
- 删除 `ValidateFinanceNettingConfirmation` 的确认语义，改为建账事务内的生效校验
  `ValidateFinanceNettingActivation`（同口径：账单有效、同单位同币种、可用余额充足）。
- D3 下删除 `Create`、`Preview`、`PlanFinanceNetting`、`ApplyFinanceNettingPreviewAmounts`、
  `financeNettingRequestHash` 等仅服务独立建单的代码；保留批量建账使用的部分。
- 新增 `FinanceNettingCapabilities`（`CanDelete`、`DeleteBlockedReason`、`CanReverse`、
  `ReverseBlockedReason`），由仓储按事实计算，列表/详情与写入阻断共用同一判定函数。

## 数据层

### 建账生效（`data/finance_bill_batch.go`）

在现有 NETTING 批量建账事务内，账单与对冲写入之后：

1. 按主键排序锁定参与分摊的账单（复用 `LockNettingBills`），执行 `ValidateFinanceNettingActivation`；
2. 对冲写 `status=CONFIRMED`、`confirmed_at/by`，分摊写 `active=true`；
3. `validateFinanceCorrectionCoverages(billIDs)`；
4. 不单独触发 `reconcileCommissionEconomicSource`：批量建账事务末尾已有
   `reconcileBillEconomics(... "BILL_BATCH_CREATE" ...)`（`finance_bill_batch.go:230`），只要分摊在它之前
   已 `active=true`，这一次重算即同时反映账单与对冲。该分支写调整时按父单原来源归属
   （`fee_correction_commission.go:312-314`），**不会**产生 `source_netting_id` 指向新对冲的调整，
   因而新建对冲不会因自身副作用而无法删除。实施时用集成测试确认经济投影确实读取已生效对冲分摊。
5. 每张对冲写 `finance.netting.create` 审计。

**现存不一致（顺带修正）**：现 `Confirm` 传 `"NETTING_CONFIRM"`，而 `applyCommissionEconomicPlans`
只识别 `NETTING_CREATE / NETTING_REVERSE`（`fee_correction_commission.go:310`），确认触发的调整落入
默认分支、不带来源。去掉 Confirm 后该字面量消失；`NETTING_CREATE` 分支若无其他调用方一并删除。

**锁序风险（审阅重点）**：现 `Confirm` 锁序为 对冲 → 账单 → 提成父单；建账事务锁序为
费用/订单 → 账单 → 对冲 → 提成父单。需确认批量建账已持有的订单/费用锁与提成重算读取的订单集合
不会与「普通费用修改触发经济重算」形成反序。实施时以 `finance_netting_transaction_integration_test.go`
为基础补并发用例。

### 删除（`data/finance_netting.go`）

单个 `WithinTransaction` + `WithTx`：

1. 解析分摊 → 账单 → 受影响订单；按 `lockOrdersForFinanceReversal` 同样的固定锁序先锁订单；
2. `ForUpdate` 锁对冲，比对版本（409），状态必须 `CONFIRMED`；
3. 复核 `netting_id` / `source_netting_id` 引用不存在（任一存在返回 `FINANCE_NETTING_DELETE_BLOCKED`，
   元数据带提成号/调整号）；
4. 按主键排序锁定来源账单；
5. 删除 `finance_netting_allocations`（netting_id）→ `finance_nettings`，核对删除行数；
6. `validateFinanceCorrectionCoverages(billIDs)`；
7. 对受影响订单调用 `reconcileBillEconomics(..., {Kind: "NETTING_DELETE", ID: nettingID})`，按删除后事实
   重算其他提成。新种类须加入 `fee_correction_commission.go:312` 的「按父单原来源归属」分支，
   不得写 `source_netting_id`（对冲已删除，写入会违反外键）。
8. 写 `finance.netting.delete` 审计（只记对冲号、组织、操作人）。

### 能力投影

- `can_delete`：`CONFIRMED` 且无提成/调整引用。原因文案：「已被提成 CM001、调整 CM001-ADJ002 引用，
  请改用反冲」。
- `can_reverse`：`CONFIRMED` 且存在提成事实引用（无引用时直接删除即可，反冲按钮隐藏或置灰提示
  「无提成引用，请直接删除」）。审阅可选择让 `can_reverse` 对所有 `CONFIRMED` 为真。
- 列表批量计算：一次查询本页对冲的提成/调整引用，避免 N+1。

### 其他清理

- `finance_bill_write.go:386-389, 485-487, 568-574`：去掉 DRAFT 对冲分支；阻断文案按对冲能力给出
  「删除」或「反冲」。
- `finance_commission_application_candidates.go`、`workbench.go`、`finance_report*`、
  `finance_settlement_projection.go` 等按 `StatusDRAFT/CANCELLED` 过滤处逐一清理
  （实施时 `grep -rn 'financenetting.*Status\|nettingent.Status' server/internal/data`）。
- `server/cmd/sync-dev/main.go:1839`：注入的 DRAFT 对冲改为 CONFIRMED（同步激活分摊与本位币）。

## Ent Schema 与迁移

- `schema/finance_netting.go`：`status` 枚举改 `CONFIRMED / REVERSED`，默认值去掉；删除
  `cancelled_at / cancelled_by / cancellation_reason` 与 `cancelled_by_user` 边；`user.go` 去对应反向边。
- 新迁移 `server/migrations/<链尾时间>_finance_netting_no_draft.sql`（单事务）：
  1. 删除 `status IN ('DRAFT','CANCELLED')` 的对冲分摊与对冲（先断言这些对冲无提成/调整引用，
     有则 `RAISE EXCEPTION`）；
  2. 删除取消相关 CHECK、外键、列；状态 CHECK 收紧；去掉列默认值。
  以 `20261119100000_finance_bill_hard_delete.sql` 为范本，先在开发库核对实际约束名。

## 前端

- `web/src/pages/finance/nettings/index.tsx`：去掉确认/取消，操作列为「删除」「反冲」，均按服务端能力
  置灰 + 悬停原因；删除二次确认不填原因；状态映射、筛选、统计卡（「已确认」→「已生效」）、
  `ledgerExport.ts` 同步。
- `web/src/features/finance/bill-creation/`：NETTING 模式提交成功提示改为「对冲已生效」，结果页可跳转对冲单；
  如有「需到对冲管理确认」类文案一并删除。
- 账单详情/列表中对冲依赖提示按新文案展示。

## 规范同步

`glossary.md`（对冲条）、`error-catalog.md`、`finance-ledger-snapshots.md`、`finance-bill-currency.md`、
`finance-commission-lock.md`（触发种类改名）、`database-guidelines.md`（若列出对冲状态）。
