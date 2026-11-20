# 设计：提成生成即生效与删除

## 状态模型

| 实体 | 现状 | 改后 |
| --- | --- | --- |
| 提成 `FinanceCommission` | DRAFT → CONFIRMED → PAID；CANCELLED（用户取消或来源反冲） | 手工：CONFIRMED → PAID；申请：PENDING_APPROVAL → CONFIRMED → PAID；CANCELLED 保留系统反冲及重提剔除；用户撤销 = 条件物理删除 |
| 调整 `FinanceCommissionAdjustment` | DRAFT（仅手工）→ CONFIRMED → PAID；CANCELLED（用户或系统） | CONFIRMED → PAID；CANCELLED 仅系统重建/反冲；用户撤销手工调整 = 条件物理删除 |

## 契约（`server/api/finance/v1/settlement.proto`）

- `FinanceCommissionStatus`：`DRAFT = 1` 改名 `PENDING_APPROVAL = 1`（同编号）。调整共用该枚举但不会取到
  `PENDING_APPROVAL`；审阅可选择给调整拆独立枚举。
- 删除 `rpc ConfirmCommission`、`rpc ConfirmCommissionAdjustment`、`rpc CancelCommissionAdjustment` 及消息。
- `rpc CancelCommission` → `rpc DeleteCommission`：`DELETE /api/v1/finance/commissions/{id}?expectedVersion=`。
- 新增 `rpc DeleteCommissionAdjustment`：`DELETE /api/v1/finance/commission-adjustments/{id}?expectedVersion=`。
- 权限保持 `system.finance.commission.manage`。
- `FinanceCommission` 新增 `can_delete`、`delete_blocked_reason`；`cancelled_*` 保留（仅系统作废）；
  `confirmed_at / confirmed_by` 表示生效时间/生效人（手工 = 生成时，申请 = 批准时）。
- `FinanceCommissionAdjustment` 新增 `can_delete`、`delete_blocked_reason`（与 `can_execute` 并列）。
- 工作台 proto：提成卡「草稿」桶改为「待审批申请」件数与金额（字段改名，见数据层）。

## 领域层

- `CommissionDraft` → `CommissionPendingApproval`；`PlanCommissionReversal` 去掉调整 DRAFT 分支，
  `PENDING_APPROVAL` 提成被来源反冲时与原 DRAFT 一样作废；`CalculateCommissionPayment` 只认 CONFIRMED 调整（不变）。
- `CommissionUsecase.Create`（手工）：状态 `CONFIRMED`，幂等预查前查墓碑。手工提成与手工调整在新行插入成功后，都必须在同一写事务提交前复查墓碑，命中则回滚。
- 删除 `Confirm`、`ConfirmAdjustment`、`Cancel`、`CancelAdjustment`；新增 `Delete`、`DeleteAdjustment`。
- `CreateAdjustment`：写 `CONFIRMED`；要求父单 `CONFIRMED` 或 `PAID`；幂等预查前查墓碑。
- 能力判定 `CommissionDeleteBlock(...)`、`AdjustmentDeleteBlock(...)`，投影与写入共用。

## 数据层

### 写入内核拆分

现手工生成与申请提交共用 `commissionRepo.Create` 内核（`finance_commission_application_submit.go:538` 起构造
`biz.CommissionDraft` 后调用）。改为：

- 内核 `createCommissionFact(ctx, tx, org, c, snapshot, status, audit)`：只做编号、计算明细、活跃去重与写入，
  `status` 由调用方显式给出，Schema 不再有默认值。
- 手工路径 `commissionRepo.Create`：在内核前后补齐原确认复核（见下）后写 `CONFIRMED`。
- 申请路径 `ensureCandidateCommission`：写 `PENDING_APPROVAL`，调用方在同一提交事务内紧接着写申请明细绑定；
  由于明细对 `commission_id` 全局唯一，不存在「未被占用的待审批提成」，删除原「复用本人未占用 DRAFT」分支
  （`candidate.existingID` 只在原单重提时来自本申请旧明细）。

### 手工生成复核（并入 `Create` 事务，锁序沿用现确认路径）

1. 锁员工 User；
2. 解析来源订单集合，`lockOrdersSortedForFinance`；
3. `ensureCommissionOrdersReady`；
4. `calculateCommission(..., lock=true)` 生成明细与来源指纹；
5. 拦截存在未建账费用（`ErrCommissionUnconfirmedFees`，文案「来源订单存在未建账费用，不能计提」）；
6. 活跃去重：同来源 + 员工 + 身份已存在非 CANCELLED 提成则拒绝；
7. 写 `CONFIRMED`、明细、审计。

审阅重点：现 `Create` 是否已是「员工 → 订单 → 来源/账单」锁序；若不是，以确认路径为准统一。

### 申请审批

- `confirmCommissionsForApplicationApproval`：前置状态 DRAFT → PENDING_APPROVAL，其余不变。
- 候选（`finance_commission_application_candidates.go`）、提交（`..._submit.go`）中的 DRAFT 引用同步改名。
- 驳回重提若仅部分明细仍有效，在同一事务内对被剔除且仍为 `PENDING_APPROVAL` 的提成加锁并置
  `CANCELLED`，递增版本、记录系统原因和审计，再解除该明细绑定；已终结的提成保持原状。
  现有规则至少一笔保留才提交，全失效仍整体回滚并保持原申请和明细。
- 用内部可空字段 `cancellation_kind` 标记 `APPLICATION_LINE_REMOVED`。月申候选的「仅存在取消记录」阻断
  计算忽略这种系统记录，其余取消记录继续按原规则。资格恢复后按当前规则和归属重新计提，不复用作废单。

### 删除提成

单个 `WithTx`，锁序订单 → 提成父单 → 调整：

1. 按明细订单 `lockOrdersSortedForFinance`；
2. `ForUpdate` 锁提成，比对版本（409）；状态必须 `CONFIRMED`；
3. 阻断：存在**任何**调整（不论状态）；存在任何申请明细引用；
4. 删除提成明细 → 提成，核对行数；写墓碑（`COMMISSION`）与 `finance.commission.delete` 审计。

`PENDING_APPROVAL` 提成恒被申请明细引用，不可删除；系统作废的 CANCELLED 提成不提供删除。

### 创建与删除手工调整

- 创建冲减：写入前 `ensureCommissionAdjustmentBalances(parent, current, amount)`（`finance_commission_adjustment.go:359`，
  订单行 + 父提成两层）。
- 删除：
  1. 按原调整迁移路径先排序锁定父单涉及的订单，再锁父提成与调整，比对调整版本；
  2. 条件：`source_type = MANUAL`、`status = CONFIRMED`、`execution_method IS NULL`、`parent_payment_id IS NULL`；
  3. 若为增提：调用 `ensureCommissionAdjustmentBalances(..., current, decimal.Zero)`。该函数已经排除
     当前调整 ID，所以不再扣除其金额。任一层为负返回 `ErrCommissionAdjustmentExceeds`；
  4. 物理删除；写墓碑（`COMMISSION_ADJUSTMENT`）与审计 `finance.commission_adjustment.delete`。

### 工作台

- `workbench.go:152-221`：提成 DRAFT 桶改为按申请头 `status = PENDING_REVIEW` 统计（件数、合计金额取申请头汇总），
  调整 DRAFT 桶删除；`WorkbenchCommissionSummary.DraftCount/DraftAmount` 改名 `PendingApplicationCount/Amount`。
- `workbench.go:152` 「是否有提成历史」的状态集合改为 `PENDING_APPROVAL, CONFIRMED, PAID`。

### 其他清理

`fee_correction_commission*.go`、`finance_commission_adjustment.go`、`finance_commission_payment.go`、
`finance_commission_ledger.go`、`finance_commission_selectors.go`、`finance_commission_mapping.go` 中 DRAFT 引用
按新语义改写（`grep -rn 'StatusDRAFT\|CommissionDraft' server/internal`）；`server/cmd/sync-dev/main.go` 注入数据按新状态。

## Ent Schema 与迁移

- `schema/finance_commission.go`：枚举 `DRAFT` → `PENDING_APPROVAL`，去默认值；新增内部可空 `cancellation_kind`，既有记录为空。
- `schema/finance_commission_adjustment.go`：枚举去 `DRAFT`，去默认值。
- 新迁移 `<链尾时间>_finance_commission_no_draft.sql`（单事务）：
  1. 被申请明细引用的 `DRAFT` 提成 → `PENDING_APPROVAL`；
  2. 未被引用的 `DRAFT` 提成（手工草稿）与 `DRAFT` 调整：断言数量后删除（须用户授权；开发库当前为 0）；
  3. 存量 `CANCELLED` 提成/调整保留（库内无法可靠区分用户取消与系统作废）；
  4. 收紧 CHECK、去默认值。

## 前端

- `CommissionCreateModal.tsx`：按钮「生成提成」；成功文案「提成已生成并生效」；说明改为「生成时按当前来源、费用和
  人员归属计算，生成后立即计入有效提成」。
- `commissions/index.tsx`：去掉「确认」；统计卡「待确认提成」改「待审批」；「取消」改「删除」，按 `canDelete` 置灰
  + 悬停原因；调整的「确认调整」删除，「取消调整」改「删除调整」。
- `types.ts`：DRAFT 映射改「待审批」；「反核销草稿」「冲减草稿」「增提草稿」等调整标签删除。
- `CommissionAdjustmentModal.tsx`：成功文案「提成调整已生效」；冲减超额错误直接展示服务端原因。
- 手工提成与手工调整表单按规范化意图保留幂等键。当前会话采纳成功或收到明确的 `FINANCE_RESOURCE_DELETED`
  后结束该意图，下次提交分配新键；超时和未知结果仍保留原键。调整弹窗始终挂载，需移除挂载时仅生成一次的做法。
- `CommissionDetailModal.tsx`、`PendingDecreasePanel.tsx`、`my-supplement-source.tsx`：状态兜底与提示语同步。
- 工作台提成卡：「草稿」→「待审批申请」。

## 规范同步

`glossary.md`（提成、提成调整、月度申请条）、ADR 0014（补充预审批状态改名与工作台口径）、`finance-commission-lock.md`、
`commission-scheme-assignment.md`、`workbench-todos.md`、`error-catalog.md`。
