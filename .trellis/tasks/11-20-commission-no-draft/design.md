# 设计：提成生成即生效与删除

## 状态模型

| 实体 | 现状 | 改后 |
| --- | --- | --- |
| 提成 `FinanceCommission` | DRAFT → CONFIRMED → PAID；CANCELLED（用户取消或来源反冲） | PENDING_APPROVAL（仅申请路径）→ CONFIRMED → PAID；CANCELLED 仅系统来源反冲；用户撤销 = 物理删除 |
| 调整 `FinanceCommissionAdjustment` | DRAFT（仅手工）→ CONFIRMED → PAID；CANCELLED（用户或系统重建） | CONFIRMED → PAID；CANCELLED 仅系统重建/反冲；用户撤销手工调整 = 物理删除 |

## 契约（`server/api/finance/v1/settlement.proto`）

- `FinanceCommissionStatus`：`DRAFT = 1` 改名 `PENDING_APPROVAL = 1`（同编号，语义变为「待审批」）。
  调整共用该枚举，调整不会取到 `PENDING_APPROVAL`；审阅可选择给调整拆独立枚举。
- 删除 `rpc ConfirmCommission`、`rpc ConfirmCommissionAdjustment`、`rpc CancelCommissionAdjustment` 及消息。
- `rpc CancelCommission` → `rpc DeleteCommission`：`DELETE /api/v1/finance/commissions/{id}?expectedVersion=`。
- 新增 `rpc DeleteCommissionAdjustment`：`DELETE /api/v1/finance/commission-adjustments/{id}?expectedVersion=`。
- 权限保持 `system.finance.commission.manage`。
- `FinanceCommission` 新增 `bool can_delete`、`string delete_blocked_reason`；`cancelled_at / cancellation_reason
  / cancelled_by` 保留（仅系统作废填写）。`confirmed_at / confirmed_by` 保留，表示生效时间/生效人
  （手工 = 生成时，申请 = 批准时）。
- `FinanceCommissionAdjustment` 新增 `can_delete`、`delete_blocked_reason`（与现 `can_execute` 并列）。
- `CreateCommissionResponse`、`CreateCommissionAdjustmentResponse` 返回已生效单据。

## 领域层

- `CommissionDraft` → `CommissionPendingApproval`；状态校验、列表筛选、`PlanCommissionReversal`、
  `CalculateCommissionPayment` 中对 DRAFT 的分支按新语义改写：
  - `PlanCommissionReversal`：调整不再有 DRAFT，删除相应分支；`PENDING_APPROVAL` 提成被来源反冲时
    与原 DRAFT 一样作废。
- `CommissionUsecase.Create`：状态写 `CONFIRMED` + `ConfirmedAt/By`；仓储 `Create` 承担原确认复核。
- 删除 `Confirm`、`ConfirmAdjustment`、`Cancel`、`CancelAdjustment`；新增 `Delete`、`DeleteAdjustment`。
- `CreateAdjustment`：写 `CONFIRMED`；要求父单 `CONFIRMED` 或 `PAID`（沿用原确认条件）。
- 能力判定函数 `CommissionDeleteBlock(commission, facts)` 与 `AdjustmentDeleteBlock(...)` 供投影与写入共用。

## 数据层

### 手工生成（`data/finance_commission_write.go` `Create`）

把 `Transition` 的 CONFIRMED 分支并入生成事务，锁序沿用现确认路径：

1. 锁员工 User；
2. 解析来源订单集合，`lockOrdersSortedForFinance`；
3. `ensureCommissionOrdersReady`；
4. `calculateCommission(..., lock=true)` 生成明细与来源指纹（生成即为当前事实，无需与旧指纹比对）；
5. 拦截存在未建账费用（`ErrCommissionUnconfirmedFees`，文案改为「来源订单存在未建账费用，不能计提」）；
6. 重复计提防护：同来源 + 员工 + 身份已存在非 CANCELLED 提成则拒绝（现 `StatusNEQ(CANCELLED)` 查询保留）；
7. 写提成 `CONFIRMED`、明细、审计 `finance.commission.create`。

审阅重点：现 `Create` 是否已按「员工 → 订单 → 来源/账单」锁序；若不是，以确认路径的锁序为准统一。

### 申请路径

- `finance_commission_application_submit.go`：受控创建/复用的状态由 DRAFT 改为 `PENDING_APPROVAL`；
  「复用本人未占用的 DRAFT 提成」逻辑：手工路径不再产生预审批提成，复用对象只剩被驳回申请遗留的
  `PENDING_APPROVAL` 提成，口径改为「复用本人未被待审批/已批准申请占用的 PENDING_APPROVAL 提成」。
- `confirmCommissionsForApplicationApproval`：状态前置条件 DRAFT → PENDING_APPROVAL，其余不变。
- 候选（`finance_commission_application_candidates.go`）同步改名。

### 删除提成

单个 `WithTx`，锁序与原 Cancel 一致（订单 → 提成父单 → 调整）：

1. 按明细订单 `lockOrdersSortedForFinance`；
2. `ForUpdate` 锁提成，比对版本（409）；状态必须 `CONFIRMED`；
3. 阻断：存在 `status <> CANCELLED` 的调整；存在任何 `finance_commission_application_lines.commission_id = id`；
4. 删除该提成全部 `CANCELLED` 调整 → 提成明细 → 提成，核对行数；
5. 审计 `finance.commission.delete`。

`PENDING_APPROVAL` 提成恒被申请明细引用，不可删除（财务驳回申请即可，驳回后员工可重提或放弃）。

审阅待定：被**已驳回且不会重提**的申请明细引用的 `PENDING_APPROVAL` 提成会一直保留。是否允许财务删除
「仅被已驳回申请引用」的提成（连带删除那些已驳回申请明细并重算申请头汇总）？当前推荐**不做**，
保持最薄闭环。

### 删除手工调整

1. 锁父提成与调整，比对调整版本；
2. 条件：`source_type = MANUAL`、`status = CONFIRMED`、`parent_payment_id IS NULL`；
3. 物理删除；审计 `finance.commission_adjustment.delete`。
系统调整（经济重建、反冲追回）不提供删除，保持现状。

### 其他清理

- `workbench.go:152-221`：DRAFT 桶改为 PENDING_APPROVAL（「待审批」），调整 DRAFT 桶删除；
  `biz.WorkbenchCommissionSummary` 字段 `DraftCount/DraftAmount` 改名 `PendingApprovalCount/Amount`，
  契约同步（`workbench` proto）。
- `fee_correction_commission*.go`、`finance_commission_adjustment.go`、`finance_commission_payment.go`、
  `finance_commission_ledger.go`、`finance_commission_selectors.go`、`finance_commission_mapping.go`
  中 DRAFT 引用逐一按新语义改写（实施时 `grep -rn 'StatusDRAFT\|CommissionDraft' server/internal`）。
- `server/cmd/sync-dev/main.go`：提成与申请注入数据按新状态（待审批申请的提成写 `PENDING_APPROVAL`）。

## Ent Schema 与迁移

- `schema/finance_commission.go`：枚举 `DRAFT` → `PENDING_APPROVAL`，默认值去掉（创建方必须显式给状态）。
- `schema/finance_commission_adjustment.go`：枚举去掉 `DRAFT`，默认值去掉。
- 新迁移 `<链尾时间>_finance_commission_no_draft.sql`（单事务）：
  1. 提成：被申请明细引用的 `DRAFT` → `PENDING_APPROVAL`；未被引用的 `DRAFT`（手工草稿）——推荐**物理删除**
     （连同明细与其已取消调整），备选按生成即生效补为 `CONFIRMED`（迁移里无法安全复核指纹，不推荐）；
  2. 调整：`DRAFT` 推荐物理删除；
  3. 用户手工取消的 `CANCELLED` 提成/调整：库内无法区分「用户取消」与「系统作废」（取消原因文本不同，
     但不可靠），推荐**保留**存量 CANCELLED 记录，不做清理；
  4. 收紧 CHECK、去默认值。
  开发库当前提成 2 条均为 CONFIRMED、无调整；执行任何删除前先取得用户授权。

## 前端

- `CommissionCreateModal.tsx`：提交按钮「生成提成」；成功文案「提成已生成并生效」；删除「草稿确认时会重新校验」
  类说明，改为「生成时按当前来源、费用和人员归属计算，生成后立即计入有效提成」。
- `commissions/index.tsx`：去掉「确认」操作与 DRAFT 统计卡（改「待审批」）；「取消」改「删除」，按 `canDelete`
  置灰 + 悬停原因；调整的「确认调整」删除，「取消调整」改「删除调整」。
- `types.ts`：状态映射 DRAFT → 待审批；「反核销草稿」「冲减草稿」「增提草稿」等调整标签删除。
- `CommissionAdjustmentModal.tsx`：成功文案「提成调整已生效」。
- `CommissionDetailModal.tsx`、`PendingDecreasePanel.tsx`、`my-supplement-source.tsx`：状态兜底值与提示语同步。
- 工作台提成卡：「草稿」→「待审批」。

## 规范同步

`glossary.md`（提成、提成调整条）、ADR 0014（补充说明预审批状态改名）、`finance-commission-lock.md`、
`commission-scheme-assignment.md`、`workbench-todos.md`、`error-catalog.md`。
