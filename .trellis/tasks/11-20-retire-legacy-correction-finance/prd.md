# 退役旧更正账务与无用财务接口

## 背景

当前改单规则（`.trellis/spec/server/backend/order-fee-correction.md` §2）要求：
改单前原费用必须没有有效账单，批准时锁内再校验（`order_fee_correction_apply.go:80`）；
批准后原费用与冲回费用都标记为不需要建账（`order_fee_correction_apply.go:84-90`），
只有替代费用需要建账。

因此旧规则下的「原账单 ↔ 冲回账单 更正内部对冲」链路已不可能再产生，但服务端财务
各处仍保留整套旧逻辑，并且把**替代费用**也当成特殊费用对待：

- 替代费用必须单独成账单、不能与普通费用同单（`biz/finance_bill_fees.go:104-107`、
  `biz/finance_bill_batch.go:80-95`、`data/finance_bill_fees.go:41-44`）；
- 替代费用账单之间的对冲会写入 `correction_request_id`，在结算投影中被标为
  「更正内部结算」，**提成计算会跳过它**（`biz/finance_commission_economics.go:125`）——
  替代费用是正式收入，跳过会少算提成；
- 账单有「用途」字段（`NORMAL` / `CORRECTION_REVERSAL`），列表、详情、导出都展示
  「更正冲回」，但 `FinanceBillPurposeForFee` 恒返回 `NORMAL`。

开发库核对（2026-11-20）：用途非 NORMAL 的账单 0、带更正来源的对冲 0、
带来源费用的对冲分配 0、仍挂账单的被替代费用 0、需要建账的冲回费用 0、
带来源的费用 0。

另外有一批前端从不调用的财务接口：`CreateBill`、`CreateNetting`、`PreviewNetting`、
`GetNetting`、`SearchFeeSettings`、`SearchBillingUnits`、`SearchTaxableServices`、
`GetExchangeRateImport`。

## 目标

财务只按「当前有效、需要建账」判断费用，不再关心费用是否来自改单；删除旧更正账务
和无人调用的接口。改单本身（申请、审核、费用替代、提成归属沿来源链）不变。

## 决定

- **D1 替代费用在财务里就是普通费用**：可与普通费用同单建账、同单对冲；其核销与
  对冲正常计入提成。（用户已确认，2026-11-20）
- D5 开发库数据可随意处理（用户授权，2026-11-20）：迁移断言若遇到旧更正数据，
  可直接删除这些开发数据后重跑，无需再次确认。
- D2 改单仍要求原费用先回退账务；「待审改单的原费用不能建账」
  （`data/finance_bill_fees.go:39,319-326`）保留。
- D3 费用台账的 `correctionRequestId` 展示与「更正冲回」导出（`fees/ledgerExport.ts:37`，
  按费用经济效果显示）保留，这是费用维度信息，不是账务链。
- D4 提成归属沿 `order_fees.source_fee_id` 找根费用（`rootOf`）保留。

## 需求

- R1 账单：删除 `purpose` 字段与 `CORRECTION_REVERSAL`、`FinanceBillPurposeForFee`、
  账单 `CorrectionRequestID` 推导与分组键里的更正维度、加费/建账时的更正同单校验、
  被替代费用受保护校验（`ErrFeeCorrectionProtected` 在账单费用维护中的分支）；
  开票登记里 `Purpose != NORMAL` 判断删除。前端账单列表「用途」列、详情「费用更正冲回」、
  账单导出用途列删除。
- R2 对冲：删除 `finance_nettings.correction_request_id`、
  `finance_netting_allocations.source_fee_id` 及其在批量对冲配对、分配、校验中的使用；
  删除 `data/finance_correction_netting.go`。
- R3 结算投影与提成：删除 `ErrFinanceCorrectionSettlementRequired`、`SupersededAt` 判断、
  `SourceFeeID` 定向分配、`CorrectionRequestID` / `IsCorrectionSettlement` 及提成里的跳过分支；
  删除 `data/finance_correction_coverage.go`。
- R4 开票：删除 `checkCorrectionInvoiceAncestors`（原费已无账单，原票必然已回退）。
- R5 接口：删除上述 8 个 RPC 及只服务于它们的用例、仓储方法、DTO 与权限规则；
  `system.finance.netting.create` 仍被批量对冲建账使用，保留。
- R6 迁移：断言上述 0 计数成立后删列、删约束；任一不满足即失败停止，不自动修复。
- R7 规范：更新 `order-fee-correction.md` §5「旧经济链…仍按 source_fee_id 读取」等条目，
  以及 glossary / error-catalog / capability-navigation 中相关内容。

## 不在范围

- `FinanceBillUsecase.Create`（单张建账用例）：RPC 已删，但约 25 处集成测试以它作造账单夹具，
  改走批量建账需重写夹具（批次编号规则与批次清理），本任务暂留，作为后续清理项。

- 改单申请、审核、撤回、费用替代写法与提成归属规则。
- 发票作废 / 红冲 / 改登记的合并。

## 验收标准

- [x] 一笔 REPLACE 改单批准后，替代费用可与同客户同币种普通费用建在同一张账单，
      可正常核销、对冲、开票。
- [x] 替代费用的回款计入月度提成（与普通费用一致）。
- [x] 待审改单的原费用仍不可建账；原费用有账单时改单仍被拒绝。
- [x] 源码与 proto 中不再出现 `CORRECTION_REVERSAL`、`FinanceBillCorrectionReversal`、
      `ErrFinanceCorrectionSettlementRequired`、`IsCorrectionSettlement`、
      `checkCorrectionInvoiceAncestors`、`correctionReversalCashCoverage`，以及 8 个 RPC。
- [x] 迁移在开发库执行成功；`pnpm run check:fast` 通过。

## 实施结果（2026-11-20）

- 组 A `5a2ab91e`：删除 8 个前端未调用的财务 RPC；对冲只剩批量对冲建账一条写入路径。
- 组 B `26d52c90`：退役旧更正账务链，迁移 `20261120170000_retire_legacy_correction_finance.sql`
  已在开发库执行；替代费用按普通费用处理（集成测试 `TestFinanceBillReplacementFeeIsOrdinaryPostgres`）。
- 验证：`pnpm run check:fast` 通过；财务相关 PostgreSQL 集成测试通过；REA 浏览器实测账单列表/详情、
  对冲管理、费用明细正常。
- 已知与本任务无关的既有失败（在改动前提交上同样失败）：`TestOrderClosurePendingCorrection*` 三个、
  `TestBillingUnitCatalogColdStartPostgres`。
- 后续：`FinanceBillUsecase.Create` 单张建账用例仍作测试夹具入口，待改造夹具后删除。
