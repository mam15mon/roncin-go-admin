# 全局汇率按 ETD/ETA 继承与财务链路一致性修复（PRD）

## 1. 背景与问题

1. **发票登记仍按开票日强查周汇率**：
   - 账单已改为直接继承费用（按出口 ETD / 进口 ETA 确定）汇率与本位币快照，但发票登记/修订仍按 `invoiceDate` 查询周汇率，且无手工覆盖口；一旦当周未维护汇率，独立开票及「建账同时登记发票」均直接被 `FEE_EXCHANGE_RATE_MISSING` 卡死，并导致「费用 → 账单 → 发票」三层本位币口径割裂。
2. **改航期仍会回刷已建账（未开票核销）费用**：
   - `refreshFeeRatesForOrders` 仅保护已有发票/免票/核销/对冲账单上的费用，对已建账但未开票核销的费用仍按新航期重写汇率，而账单行不动，造成费用/毛利报表与账单/提成再次分裂；另一方面，去掉账单或移出费用后，先前冻结在旧航期的费用若落后于当前 ETD/ETA，也不会自动同步到最新航期汇率。
3. **资金流水手工汇率权限过严且前后端精度校验不一致**：
   - 录流水财务须额外拥有 `system.finance.exchange_rate.update`（维护全公司汇率权限）才能填单笔流水实际银行汇率；前端输入校验仍为 8 位小数，提交 5–8 位小数会被后端 4 位小数校验拒收。
4. **缺汇率报错盲区与前端死枚举展示缺陷**：
   - 资金流水与非 CNY 分公司月度提成缺汇率不返回 `currency / week_start / direction` 元数据，前端 `describeRateMissing` 还将所有缺汇率统一硬编码为「费用」；
   - 发票与资金流水前端仍判断已废弃的 `'BASE_CURRENCY'` 枚举，导致本币单据错误显示「系统」标签；发票详情存在 `exchangeRateDate || invoiceDate` 静默日期回退。

## 2. 目标与范围

- **包含**：
  - 发票登记与修订（含批量建账组合开票）改为直接按分摊比例继承来源账单行（`FinanceBillLine`）汇率与本位币快照；单汇率沿用一致快照，跨汇率/跨日期合开自动计算 `base_currency_amount / total_amount` 4 位加权汇率、`source = DERIVED`、`exchange_rate_date = NULL`、`exchange_rate_setting_id = NULL`，并正式迁移放宽 `finance_invoices_exchange_snapshot_consistency` CHECK 约束。
  - 订单改航期时，对处于有效账单行（`active = true`）上的费用一律冻结汇率（也不因新周缺汇率阻塞改航期）；删除账单或从账单移出费用释放占有后，同一事务内自动将非手工（`!= MANUAL`）、订单未锁单且汇率日期落后于当前 ETD/ETA 的刚释放费用补刷为当前航期周汇率（新周缺汇率则整体回滚并明确报错）。
  - 资金流水（含独立新增、核销补差额、建账组合补差额）具备 `FinanceCashflowCreate` 权限即可手填银行实际汇率，前端取消 `canUpdateExchangeRates` 门禁并收紧为 4 位小数校验。
  - 全站缺汇率报错补齐 `scene`（`FEE` / `CASHFLOW` / `COMMISSION`）、`currency`、`week_start`、`direction` 元数据，前端按场景展示准确提示。
  - 提取跨页面共享的 `web/src/features/finance/rate-source/index.ts`，统一账单、发票、资金流水的汇率来源展示，移除 `'BASE_CURRENCY'` 死分支与发票详情静默日期回退。
- **不包含**：
  - 资金流水仍按交易日期自动匹配周汇率（保留手填银行实际汇率能力），核销与对冲继续仅消费既有本位币快照并核算汇差；
  - 不触碰既有未提交目录 `.trellis/tasks/11-24-finance-workflow-audit/`。

## 3. 验收标准

1. 周汇率表中无开票周汇率时，已建外币账单仍可正常完成独立发票登记、修订及建账组合开票，发票折本币精确继承账单行。
2. 订单费用加入账单后修改订单 ETD/ETA，该费用汇率不变且不受新周缺汇率阻塞；删除账单或移出费用释放该费用后，若订单 ETD/ETA 已改变且费用非 `MANUAL` 且订单未锁单，自动刷新为新航期周汇率并写审计，若新周缺汇率则带元数据报错并整体回滚。
3. 具备 `FinanceCashflowCreate`、不具备 `FinanceExchangeRateUpdate` 的用户可在资金流水、核销补差额与建账组合中填报最多 4 位小数的手工汇率，前端拦截超过 4 位小数的输入；资金流水及非 CNY 提成缺汇率展示精确场景、币种与自然周周一日期。
4. 本币发票与本币资金流水展示「本币」标签；`pnpm run check:server`、`pnpm run check:web` 及真实 PostgreSQL 相关集成测试全部通过。
