# 技术设计（Design）

## 1. 数据库迁移与 Schema（Ent）

1. **新增正式迁移 `server/migrations/20261127150000_finance_bill_inherit_fee_exchange_rate.sql`**：
   - 删除单汇率乘积约束：`DROP CONSTRAINT IF EXISTS "finance_bills_base_amount_composition"`。
   - 允许 `finance_bills.exchange_rate_date` 为空（多日期合单时置 `NULL`）。
   - 为 `finance_bill_lines` 增加 `exchange_rate_source`、`exchange_rate_date`、`exchange_rate_setting_id`（外键关联 `exchange_rate_settings(id)` 及索引），并增加 `exchange_rate > 0` 与来源枚举 CHECK 约束。
   - 安全回填既有开发行：优先取关联 `order_fees` 的汇率来源/日期/设置 ID，缺失时回退所属 `finance_bills`。
2. **Ent Schema**：
   - `finance_bill.go`：`exchange_rate_date` 改为 `Optional().Nillable()`。
   - `finance_bill_line.go`：新增 `exchange_rate_source`、`exchange_rate_date`、`exchange_rate_setting_id` 及索引，运行 `go -C server generate ./...`。

## 2. Protobuf 契约与前端客户端

- `server/api/finance/v1/settlement.proto`：
  - `FinanceBillLine` 新增 `string exchange_rate_source = 21;`、`string exchange_rate_date = 22;`、`optional string exchange_rate_setting_id = 23;`。
  - 更新 `FinanceBill` 字段 32–35 注释：单汇率一致时继承该汇率/来源/日期/设置 ID；多汇率合单时 `exchange_rate` 为 4 位加权参考汇率、`exchange_rate_source = "DERIVED"`、`exchange_rate_date` 与 `exchange_rate_setting_id` 为空。
- 执行 `make -C server api && pnpm run generate:web-client`。

## 3. 后端领域与仓储逻辑

1. **行继承与头汇总（`biz/finance_bill_fees.go`、`biz/finance_bill.go`、`biz/finance_bill_batch.go`）**：
   - `NewFinanceBillLineFromFee` 直接复制 `fee.ExchangeRate`、`fee.ExchangeRateSource`、`fee.ExchangeRateDate`、`fee.ExchangeRateSettingID`、`fee.BaseCurrencyAmount`。
   - 重写 `RecomputeFinanceBillAmounts(bill, lines)`：校验每条活动行的原币、本位币、汇率与本位币金额正数不变量，累加 `total = Σ line.TotalAmount`、`net = Σ line.NetAmount`、`tax = total - net`、`base = Σ line.BaseCurrencyAmount`（均 `RoundBank(8)`）。
   - 通过 `deriveBillHeaderExchangeRate` 推导头汇率摘要：
     - 所有有效行汇率相等：头汇率为该汇率；若行 `ExchangeRateSource` 全空（历史单元测试桩场景），保留 `bill` 原头来源/日期/设置 ID；否则各行一致取一致值，不一致时来源 `DERIVED`、日期 `""`、设置 ID `nil`。
     - 存在不同汇率（多汇率合单）：`bill.ExchangeRate = base.Div(total).RoundBank(4)`（若 4 位舍入后为 0 退回 `RoundBank(8)`）、`ExchangeRateSource = DERIVED`、`ExchangeRateDate = ""`、`ExchangeRateSettingID = nil`。
   - `buildFixedCurrencyFinanceBill` 与 `Create` 移除 `exchangeRate.ResolveRate(..., billDate)` 调用，仅校验 `exchangeRate.BaseCurrency` 与费用 `BaseCurrency` 一致。
   - `financeBillGroupToken` 将行级 `ExchangeRateSource` 与 `ExchangeRateDate` 纳入哈希，确保费用经航期刷新汇率后旧预览令牌必失效。
   - `data/finance_bill_write.go` 与 `data/finance_bill_batch.go` 锁内复核费用汇率与本位币快照一致；`data/finance_bill_fees.go` `UpdateFees` 保留既有行快照并写入新增行快照。
2. **对冲与账龄对齐（`biz/finance_netting.go`、`data/finance_report_aging.go`）**：
   - `planBatchFinanceNettings` 按 `bill.BaseCurrencyAmount` 比例分摊本位币（全额对冲直接取 `bill.BaseCurrencyAmount`），消除加权头汇率舍入尾差。
   - `agingReportSource` 改用 `b.base_currency_amount - COALESCE(v.base_amount, 0) - COALESCE(n.base_amount, 0) AS base_balance`，与账单列表及客户信用占用 100% 同源。

## 4. 前端展示与规范文档

- 更新 `billColumns.tsx`、`BillDetailModal.tsx`、`BillEditModal.tsx`、`BillFeeMaintenance.tsx`、`ledgerExport.ts`、`BillGroupCard.tsx`：
  - 支持 `DERIVED` 显示为「加权」标签与悬浮说明；
  - `BillDetailModal` 详情头去掉 `exchangeRateDate || billDate` 错误回退（`DERIVED` 显示「按明细（多日期）」），明细表格新增「汇率」与「汇率日期」列。
- 同步更新 `.trellis/spec/server/backend/finance-bill-currency.md`、`exchange-rate-single-rate.md`、`finance-reports.md`。
