# 设计：提成月度累计结算

## 计算口径

### 保留并复用

- `OrderCommissionAttribution`：订单销售/操作/客服三岗归属，确定（岗位 → 员工）。
- `resolveCommissionRuleForDate`（`data/finance_commission_calculation.go:82`）：按员工、岗位、日期解析方案与分配。
- `loadCommissionEconomicProjection` + `biz.ProjectCommissionEconomics`：按订单输出应收、应付（不含税本币）与
  带 `EffectiveAt` 的回款切片 `Quotas`（核销、对冲来源，已处理退款、更正经济根）。
- `biz.CommissionEconomicTarget(version, basis, realized, receivable, payable, rate)`：单个口径下的提成金额。
- `biz.ResolveCommissionCNYRate`：CNY 折算快照。

### 新增纯函数（`internal/biz/finance_commission_accrual.go`）

```go
// CommissionAccrualSlice 是截止日前一个回款切片在某岗位方案下的计提输入。
type CommissionAccrualSlice struct {
    EffectiveDate string           // 切片日期（本地业务日）
    Revenue       decimal.Decimal  // 切片不含税本币收入
    RuleID        uuid.UUID
    RuleVersion   uint64
    Basis         CommissionCalculationBasis
    RatePercent   decimal.Decimal
}

// AccrueOrderCommission 按方案分组累计切片，逐组调用 CommissionEconomicTarget 后求和。
func AccrueOrderCommission(receivable, payable decimal.Decimal, slices []CommissionAccrualSlice) (decimal.Decimal, error)
```

- 同一方案（RuleID + RuleVersion）下的切片先求和再计算，避免逐片舍入漂移；不同方案分别计算后相加。
- 切片日期无有效方案或员工分配时，该切片计 0，并在明细快照中标记「无适用方案」供展示，不阻断提交。
  （审阅可改为阻断；推荐不阻断，避免一个订单卡住整月申请。）

### 截止日与已申请

- 申请截止日 `coverage_to` = 提交月前一月最后一天（沿用）；预估截止日 = 今天。
- 已申请 = 同公司、同员工、同（岗位、订单）在状态 `PENDING_REVIEW / APPROVED / PAID` 申请中的订单行金额合计。
- 本次金额 = 累计应得 − 已申请；为 0 不出明细；可为负。
- 手工奖惩：未被任何申请行引用的奖惩全部纳入，增为正、减为负。
- 整单合计 < 0 拒绝提交（`FINANCE_COMMISSION_APPLICATION_NEGATIVE`）；= 0 且无明细时拒绝（「本期无可申请提成」）。

## 数据模型（Ent Schema）

### 保留并调整

- `finance_commission_applications`（申请头）：状态增加 `PAID`，新增 `paid_at`、`paid_by`；
  删除 `commission_count`，改为 `line_count`；`total_commission_amount`、`total_cny_commission_amount` 保留。
  唯一索引（公司、员工、提交月）保留。

### 重建

- `finance_commission_application_lines`（申请明细）：
  - `application_id`、`organization_id`、`employee_id`
  - `line_type`：`ORDER` / `MANUAL`
  - ORDER：`order_id`、`order_no`、`personnel_role`、`receivable_snapshot`、`payable_snapshot`、
    `realized_revenue_snapshot`、`cumulative_amount`、`previously_applied_amount`、`rules_snapshot`（JSON：各方案及其收入、比例、金额）
  - MANUAL：`manual_adjustment_id`（唯一，一条奖惩只能在一份申请里）
  - 通用：`base_currency`、`amount`、`cny_exchange_rate`、`cny_amount`
  - 索引：（公司、员工、岗位、订单）支撑「已申请」聚合；`order_id` 支撑订单拆分检查。

### 新增

- `finance_commission_manual_adjustments`：`organization_id`、`employee_id`、`direction`（INCREASE/DECREASE）、
  `amount`、`base_currency`、`reason`、`created_by`、`created_at`。无状态字段：是否已纳入由申请行引用推导。

### 删除

`finance_commissions`、`finance_commission_lines`、`finance_commission_adjustments` 及其与核销、对冲、更正申请、补录申请、
订单、用户、组织的边。

## 契约

### 删除的 RPC（`settlement.proto`）

`ListCommissions`、`ExportCommissions`（改为导出申请）、`ListCommissionCandidates`、`ListCommissionVerificationCandidates`、
`ListCommissionNettingCandidates`、`GetCommission`、`PreviewCommission`、`CreateCommission`、`ConfirmCommission`、
`PreviewCommissionPayment`、`MarkCommissionPaid`、`CancelCommission`、`CreateCommissionAdjustment`、
`ConfirmCommissionAdjustment`、`MarkCommissionAdjustmentPaid`、`CancelCommissionAdjustment`、`ListCommissionAdjustments`、
`GetMyFeeSupplementAdjustmentSource`。实施时以 proto 实际列表为准逐一核对。

### 保留并调整

- 财务：`ListCommissionApplications`、`GetCommissionApplication`、`ApproveCommissionApplication`、
  `RejectCommissionApplication`；新增 `MarkCommissionApplicationsPaid`（批量，带各申请 `expected_version`）、
  `ExportCommissionApplications`、`GetEmployeeCommissionEstimate`（财务按员工看预估）。
- 手工奖惩：新增 `ListCommissionManualAdjustments`、`CreateCommissionManualAdjustment`、`DeleteCommissionManualAdjustment`。
- 员工（`workbench.proto`）：`ListMyApplicationCandidates` 改为 `PreviewMyCommissionApplication`（返回截止日、订单行、奖惩行、合计）；
  `SubmitMyCommissionApplication` 保留；`ResubmitMyCommissionApplication` 语义改为「删除被驳回申请并重新提交」；
  新增 `DeleteMyCommissionApplication`、`GetMyCommissionEstimate`；`ListMyCommissionApplications`、`GetMyCommissionApplication` 保留。
- 工作台概览提成卡：本月预估金额、待审批申请数（财务视角按申请头 `PENDING_REVIEW` 统计）。
- 权限码：`commission.read / manage / export / configure` 保留；员工自助沿用现有认证规则。删除只服务旧机制的权限码（若有），
  并运行 `pnpm run generate:permission-keys`。

## 写入流程

### 提交（含重新提交）

单个共享事务：

1. `NO KEY UPDATE` 锁员工 User（串行化同一员工的提交、删除、预估无需锁）；
2. 重新提交时：锁旧申请头，校验属于本人、状态 `REJECTED`、版本，删除其明细与申请头；
3. 解析该员工在各岗位上归属的订单集合（`OrderCommissionAttribution`），取两者并集：截止日前存在回款切片的订单，
   以及该员工该岗位「已申请」金额不为零的订单。后者保证回款全部删除后（如已申请 100、最后一笔核销被删）
   订单仍进入计算，本次金额为 −100 并在下期抵扣；
4. 对每个订单 `loadCommissionEconomicProjection`，取 `EffectiveAt ≤ 截止日` 的切片，按日期解析方案，`AccrueOrderCommission`；
5. 聚合已申请金额，算本次金额；纳入未引用的手工奖惩；
6. 校验合计，写申请头与明细（CNY 快照）；唯一索引兜底同月重复；
7. 审计 `finance.commission_application.submit`。

不锁订单与账单：申请是快照，提交之后事实再变化由下一次申请体现，这正是累计模型的意图。

### 批准 / 驳回 / 标记发放

锁申请头，校验状态与版本后改状态并审计；批准不再触碰其他表。标记发放按申请主键排序加锁。

### 删除申请

本人、状态 `PENDING_REVIEW` 或 `REJECTED`、版本匹配 → 删除明细与申请头（被纳入的奖惩随之释放）；审计。

### 手工奖惩

创建即生效；删除时 `ForUpdate` 锁奖惩，确认无申请行引用后物理删除；审计。

### 预估

只读：同提交第 3–5 步，截止日为今天，不加锁，不写库。员工订单量大时按订单分页返回明细、合计单独计算。

## 拆除清单

- 业务调用：`finance_bill_write.go:111,225,330`、`finance_bill_batch.go:230`、`finance_bill_fees.go:305`、
  `finance_verification.go:386,450`、`finance_netting.go:466,556`、`fee_correction_commission.go:254,360`
  及 `order_fee*.go`、`fee_rate_refresh.go`、`order_fee_supplement_*.go` 中的提成重算或阻断。
- 文件：`biz/finance_commission{,_lifecycle,_payment,_types 中旧类型}`、`data/finance_commission_{write,payment,adjustment,
  calculation 中旧入口,ledger,selectors,mapping}`、`data/fee_correction_commission*.go`、`data/finance_bill_economics.go`、
  `fee_protected_fact.go` 中提成部分；保留并迁移可复用函数（经济投影、方案解析、CNY 折算）。
- 订单拆分（`sea_order_change_split_execute.go:636`）、单证变更（`sea_document_change_shared.go`）、`sea_order_change.go`、
  `order_write_sea_master_bill.go`、`settlement.go`、`workbench.go` 中对 `FinanceCommissionLine` 的检查改为查申请订单行。
- 规范：`finance-commission-lock.md` 整体改写为「提成月度累计」；ADR 0014 增补累计口径与驳回处理；
  `glossary.md` 提成相关条目、`workbench-todos.md`、`order-fee-correction.md`、`architecture-map.md` 同步。

## 前端

- 提成页（`web/src/pages/finance/commissions/`）：列表改为申请列表（筛选员工、月份、状态），详情展示订单行与奖惩行；
  批准、驳回、批量标记发放、导出；「手工奖惩」页签；员工预估查看。
  删除 `CommissionCreateModal`、`CommissionPaymentModal`、`CommissionAdjustmentModal`、`PendingDecreasePanel`、
  `my-supplement-source` 等旧组件与路由（同步 `web/config/routes.ts`）。
- 工作台：本月预估卡、我的申请（预览 → 提交、删除、驳回后重新提交）。
- 方案维护页（`CommissionRulesModal` 等）不变。

## 风险

- **预估性能**：员工订单多时按订单逐个加载经济投影代价高。先按「有回款切片 ∪ 已申请非零」的订单集合过滤；
  实施时用开发库量级测一次，必要时批量加载投影输入。
- **历史方案变化**：切片按日期取方案，方案追溯修改会改变以后申请的累计应得；已批准金额不变，差额进入下次申请。符合累计模型。
- **舍入**：同方案切片先求和后计算；跨方案分组舍入差在 0.01 内，不另行处理。
