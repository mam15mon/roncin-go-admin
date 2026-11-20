# 设计：对冲提交即生效与删除

## 契约（`server/api/finance/v1/settlement.proto`）

- 删除 `rpc ConfirmNetting`、`rpc CancelNetting` 及其消息。
- **保留** `rpc PreviewNetting`、`rpc CreateNetting`；`CreateNettingResponse` 返回已生效对冲。
- 新增 `rpc DeleteNetting`：`DELETE /api/v1/finance/nettings/{id}?expectedVersion=`，请求 `id`、
  `expected_version`；响应只含通用信封。权限复用 `system.finance.netting.reverse`（组织范围）。
- `FinanceNettingStatus`：删除 `DRAFT = 1`、`CANCELLED = 3` 并 `reserved 1, 3`；保留 `CONFIRMED = 2`
  （界面「已生效」）、`REVERSED = 4`。
- `FinanceNetting`：删除 `cancelled_at(16)`、`cancellation_reason(17)` 并 reserved；新增 `bool can_delete`、
  `string delete_blocked_reason`、`bool can_reverse`、`string reverse_blocked_reason`。
- `confirmed_at(15)` 保留，语义为「生效时间」（= 创建事务时间）：月度提成申请候选按它取对冲归属日期
  （`data/finance_commission_application_candidates.go:96-168`）。
- 批量建账预览（NETTING 模式）每张账单新增 `netting_amount`、`available_after_netting`（字符串 decimal），
  供工作台展示与校验。实施时先确认预览消息名（`PreviewBillBatch*`）。
- 权限清单删除 `FinanceNettingConfirm`，`pnpm run generate:permission-keys`；迁移后权限同步自动删除清单外权限码
  （`data/permission_manifest_sync.go:82`）。

## 领域层（`internal/biz/finance_netting.go`）

- 删除 `FinanceNettingDraft`、`FinanceNettingCancelled`；列表筛选只接受 `CONFIRMED / REVERSED`。
- `Create`（对冲已有账单）：写 `CONFIRMED`，事务内调用生效内核（见数据层）；`planBatchFinanceNettings`
  同样输出 `CONFIRMED`。本位币按建账时已固定的账单汇率计算。
- `ValidateFinanceNettingConfirmation` 改名 `ValidateFinanceNettingActivation`，口径不变。
- 删除 `Confirm`、`Cancel`；新增 `Delete(ctx, orgIDs, actorID, id, expectedVersion)`。
- 新增 `FinanceNettingCapabilities` 判定函数，列表/详情投影与删除写入共用。
- 新增 `FinanceNettingDeletePreservesHistory(lines, events, nettingID) error`：用
  `ProjectFinanceBillLineSettlements` 分别重放「全部事件」与「去掉本对冲事件」，比较其余每个
  `AllocationID` 在各账单行上的贡献金额；任一不同、或去掉后重放报错，返回
  `ErrFinanceNettingDeleteChangesHistory`（「后续结算依赖本对冲的抵扣顺序，请改用反冲」，元数据带依赖单号）。

## 数据层

### 生效内核（两条创建路径共用）

生效内核 `activateFinanceNettings`，在创建事务内，接收已持有订单锁的账单和待写入的对冲计划：

1. 复用 `LockNettingBills` 按主键排序锁定参与账单。在插入任何本次对冲有效分摊前，
   用锁内已有核销/对冲余额执行 `ValidateFinanceNettingActivation`；批量路径先写账单与明细，再校验待持久化的分摊。
2. 校验通过后插入对冲（`CONFIRMED`、`confirmed_at/by`）及 `active=true` 分摊。独立 CreateNetting
   插入后同事务复查幂等墓碑，命中时回滚；批次仍按批次头幂等重放。
3. `validateFinanceCorrectionCoverages(billIDs)`；
4. **完整结算重放校验**：对受影响全部订单调用 `loadCommissionEconomicProjection`（不论是否已有计提），
   沿用 `reconcileCommissionEconomicSource` 中「无已计提仍需重放退款依赖」的语义
   （`fee_correction_commission_source.go:111-119`）；
5. `reconcileBillEconomics(...)` 处理已有计提的订单。触发种类：批量路径沿用 `BILL_BATCH_CREATE`；
   `CreateNetting` 用新种类 `NETTING_CREATE`。`NETTING_CREATE` 从 `applyCommissionEconomicPlans`
   「写 `source_netting_id`」分支（`fee_correction_commission.go:310`）移到「按父单原来源归属」分支
   （`:312-314`）：新对冲触发的调整归属父提成原来源，不引用新对冲，因而不会因自身副作用无法删除。
6. 写 `finance.netting.create` 审计。

**修复说明**：原 `Confirm` 传 `NETTING_CONFIRM` 落入默认分支、`ECONOMIC_REALLOCATION` 却没有来源 ID，
违反 `commission_adjustment_source_reallocation_check`（`fee_correction_commission.go:298` 写入时）导致整体回滚。
去掉 Confirm 后该字面量消失，问题随之消除；补集成测试覆盖「订单已有提成 + 对冲产生经济调整」。

### 批量建账（`data/finance_bill_batch.go`）

- 对冲写入并生效必须在附带的发票登记、核销之前完成；核销余额校验（`finance_verification.go:283` 起已计入
  有效对冲分摊）因此自然按抵扣后余额执行。
- 预览计算每张账单 `netting_amount` 与 `available_after_netting`，与写入共用同一规划函数。批量路径按同方向下稳定的
  `groupKey` 排序并分配，先前的临时或持久化账单 UUID 不参与分配排序。预览以 `groupKey` 返回金额，
  写入在锁内复核分组令牌后用同一组键映射到最终账单 ID。独立已有账单对冲仍按已有账单主键分配。
- 事务尾部原有 `reconcileBillEconomics(... BILL_BATCH_CREATE ...)` 保留，第 4 步完整重放在其前执行。

### 服务端权限（`service/settlement_bill.go:340` 起、`service/settlement_netting.go`）

- NETTING 模式：在已解析的目标公司上追加校验 `access.FinanceNettingCreate`，不在范围内返回 `ErrPermissionDenied`。
- `CreateNetting`：保持 `netting.create`；`DeleteNetting`：`netting.reverse`。

### 删除（`data/finance_netting.go`）

单个 `WithinTransaction` + `WithTx`：

1. 解析分摊 → 账单 → 受影响订单；按现有反冲路径展开完整经济订单闭包，排序加锁并复核集合未变化；
2. `ForUpdate` 锁对冲，比对版本（409），状态必须 `CONFIRMED`；
3. 复核无提成/调整引用（存在返回 `FINANCE_NETTING_DELETE_BLOCKED`，元数据带单号）；
4. 按主键排序锁定来源账单，加载其全部账单行与结算事件（核销、对冲分摊及反转时间，复用
   `data/finance_settlement_projection.go` 的加载函数），执行 `FinanceNettingDeletePreservesHistory`；
5. 删除分摊 → 对冲，核对删除行数；写幂等墓碑（`resource_type=NETTING`，D11）；
6. `validateFinanceCorrectionCoverages(billIDs)`；完整结算重放校验；`reconcileBillEconomics`，触发种类
   `NETTING_DELETE`，放入「按父单原来源归属」分支（不得写已删除对冲的 `source_netting_id`）；
7. 写 `finance.netting.delete` 审计（对冲号、组织、操作人）。

### 能力投影

- `can_delete`：满足删除三项条件；列表按页批量查询提成/调整引用与结算事件，避免 N+1。重放比较代价较高，
  若列表性能不可接受，列表仅按「无引用 + 来源账单行上无晚于本对冲的事件」做保守投影，写入时仍做精确重放。
- `can_reverse`：`CONFIRMED`。无引用时反冲与删除都可用，界面以删除为主操作、反冲收进更多菜单。

### 其他清理

- `finance_bill_write.go:386-389, 485-487, 568-574`：去掉 DRAFT 对冲分支；阻断文案按对冲能力给「删除」或「反冲」。
- 各处 `nettingent.StatusDRAFT/CANCELLED` 过滤逐一清理（`grep -rn 'nettingent.Status\|financenettingent.Status' server/internal/data`）。
- `server/cmd/sync-dev/main.go:1839`：注入对冲改为生效（分摊 active、本位币、`confirmed_at`）。

## Ent Schema 与迁移

- `schema/finance_netting.go`：`status` 枚举改 `CONFIRMED / REVERSED`，去默认值；删除 `cancelled_at / cancelled_by /
  cancellation_reason` 与 `cancelled_by_user` 边；`user.go` 去反向边。
- 本子任务一次建立 D11 墓碑表，新增 `schema/finance_deleted_idempotency_key.go`。
- 新迁移 `server/migrations/<链尾时间>_finance_netting_no_draft.sql`（单事务）：
  1. 在迁移事务内先阻止相关表的并发写入，再复核待删集合。空库无待删记录可继续；非空时仅允许 PRD 第 11 条已授权的开发种子：
     同一 UUID、单号、组织、DRAFT 状态、种子键和请求指纹，两条分摊的账单、方向、金额与 active 标记均符合核对结果，
     无提成或调整引用。任何额外 DRAFT/CANCELLED 或目标漂移均 `RAISE EXCEPTION`，不提交任何删除。
     只按已核对的 ID 删除两条分摊和一张对冲，核对行数；该开发种子由 sync-dev 直写，无独立创建请求重放。
     重建演示对冲使用新单号、新键，先复核两张账单及明细、可用余额，避免覆盖迁移后的其他结算；
  2. 删除取消相关 CHECK、外键、列；状态 CHECK 收紧；去列默认值。
  以 `20261119100000_finance_bill_hard_delete.sql` 为范本，执行前在开发库核对约束名与目标记录（当前 1 张 DRAFT）。

## 前端

- `web/src/pages/finance/nettings/index.tsx`：去掉确认/取消；操作列「删除」（主）与「反冲」，按服务端能力置灰 +
  悬停原因；删除二次确认不填原因；状态映射、筛选、统计卡（「已确认」→「已生效」）、`ledgerExport.ts` 同步。
- `web/src/features/finance/bill-creation/`：NETTING 模式逐张展示「账单金额 / 对冲抵扣 / 可核销余额」；
  `billWorkbenchHelpers.ts:368` 的组合计校验改为按账单、以预览返回的 `availableAfterNetting` 为上限；
  成功提示按实际返回的状态和笔数生成；旧批次回放若无对冲记录，只展示剩余账单。
- 账单详情/列表中对冲依赖提示按新文案展示。

## 规范同步

`glossary.md`（对冲条）、`error-catalog.md`、`finance-ledger-snapshots.md`、`finance-bill-currency.md`、
`finance-commission-lock.md`（触发种类与归属分支）、`order-fee-correction.md`（清偿对冲直接生效）、
`database-guidelines.md`（若列出对冲状态）。
