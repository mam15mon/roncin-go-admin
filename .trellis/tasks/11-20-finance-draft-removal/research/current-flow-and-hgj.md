# 调研：现状两步流程与海管家对照

调研日期：2026-11-20。只读：读代码、只读统计开发库状态，未写入海管家。

## 海管家（来自用户提供的 REA 取证结论）

| 模块 | 海管家 | 证据（本机临时目录，未入 Git，可能被清理） |
| --- | --- | --- |
| 对冲 | 在费用明细选「创建对冲账单」，弹窗核对后提交；走建账接口并带对冲类型，之后在「账单管理」按开票、核销进度跟踪。配置审批时另走提交审批分支 | `/tmp/rea-finance.4ch7PL/js/CostEntry~…af7e8fd6.js`；`~/.local/share/rea/hgj/bill-status-20261118/核对结论.md` |
| 收付款 | 填完点「保存」即返回流水编号并打开详情，新增表单只有一个提交动作 | `/tmp/rea-finance.4ch7PL/js/EditPayReceive~…f0f66cdf.js` |
| 提成 | 选员工、规则、订单，点「发放提成」直接提交；详情页有「取消提成」 | `/tmp/rea-finance.4ch7PL/js/EditCommission~…502b31a0.js` |

未验证：海管家对冲类型账单实际何时抵扣、如何分摊（样本中有已开票仍「未核销」且有余额的对冲单据）。
本任务不移植海管家「对冲 = 一种账单」的模型，只借鉴「提交即生效」。

## Roncin 现状

### 对冲

- 唯一 UI 入口是费用页「对冲建账」（`BillWorkbench` NETTING 模式）：同一事务建应收、应付账单
  （直接 `CONFIRMED`）和 **DRAFT** 对冲单（分摊 `active=false`），见
  `server/internal/data/finance_bill_batch.go:182-197`、`biz/finance_netting.go` `planBatchFinanceNettings`。
- 用户还要去「对冲管理」点「确认」：`data/finance_netting.go` `Confirm` 锁账单、复核余额、
  重算两端本位币、激活分摊、`validateFinanceCorrectionCoverages`、
  `reconcileCommissionEconomicSource(..."NETTING_CONFIRM"...)`。
- 草稿可「取消」→ `CANCELLED`（保留记录）；已确认只能「反冲」→ `REVERSED`（保留记录，
  并按已发提成做追回）。
- 独立 `PreviewNetting` / `CreateNetting` RPC 前端无任何调用（`web/src` 只调
  Confirm/Cancel/Reverse），但费用更正清偿链路依赖它对冲**已有**账单：「原账单 + 冲回账单」→
  「冲回账单 + 替代账单」，之后才能普通核销（`data/finance_correction_integration_test.go:123` 起）。
  批量建账只接受未建账费用，接不住这条链路，故保留（第一轮审阅结论）。
- `reconcileBillEconomics` 对尚无已计提的订单直接跳过（`finance_bill_economics.go:69-75`），
  而 `reconcileCommissionEconomicSource` 对全部受影响订单做结算重放（`fee_correction_commission_source.go:111-119`）；
  改用前者时须补上完整重放校验。
- 结算投影按真实时间重放分摊与反转（`biz/finance_settlement_projection.go:49`），删除已失效分摊或
  中间对冲会改变后续分摊在账单行上的归属，删除须保全这段历史。
- 账单汇率在建账时已固定（glossary「账单」条），`Confirm` 里「草稿不冻结账单汇率」的注释已过时，
  重算结果与建账时一致。
- 权限：`system.finance.netting.confirm` 只服务确认动作。

### 收付款流水

- `CreateCashflow` 写 **DRAFT**；`ConfirmCashflow` 才可被核销（核销候选只取 `CONFIRMED`，
  `data/finance_verification.go:145`）；报表「实际收付」只读确认流水。
- `CancelCashflow`：未被有效核销占用时置 `CANCELLED`（保留记录），被占用时投影
  `cancel_blocked_reason`。
- 核销补差额（`biz/finance_verification_shortfall.go:97-100`）在同事务里「建草稿 + 立即确认」。

### 提成

- 手工路径：`CommissionCreateModal`「生成草稿」→ 列表「确认」→「发放」（预览 + 实际净额）。
  三步。
- 月度申请路径（ADR 0014）：员工提交申请时受控创建/复用 **DRAFT** 提成并由申请明细占用；
  财务整单批准即把这些 DRAFT 整批转 `CONFIRMED`；驳回不改变提成状态，员工显式重提。
  这里的 DRAFT 实际语义是「待审批」，审批是真实的业务控制点，不是多余的二次确认。
- 手工调整：`CreateCommissionAdjustment` 写 DRAFT → 确认 → 发放；系统经济调整直接写 `CONFIRMED`。
- 取消：DRAFT/CONFIRMED 且无未取消调整时置 `CANCELLED`（保留记录）。
- 外键：`finance_commission_application_lines.commission_id`、`finance_commission_adjustments.commission_id`
  指向提成；提成 `netting_id` / `verification_id` 指向来源；调整 `source_netting_id`
  指向触发对冲（ON DELETE NO ACTION）。

## 开发库存量（2026-11-20 只读统计）

| 实体 | 状态分布 |
| --- | --- |
| 对冲 | CONFIRMED 3、DRAFT 1、REVERSED 1 |
| 流水 | CONFIRMED 6 |
| 提成 | CONFIRMED 2 |
| 提成调整 | 无 |
| 核销 | ACTIVE 6 |

`server/cmd/sync-dev/main.go:1839` 会注入一张 DRAFT 对冲，需同步修改。

## 先例

`.trellis/tasks/archive/2026-11/11-19-bill-hard-delete/`：账单「取消」改物理删除，
依外键顺序清除失效关联、`can_delete` + `delete_blocked_reason` 投影、迁移物理删除存量并收紧枚举。
本任务三个子任务的删除语义沿用该范本。
