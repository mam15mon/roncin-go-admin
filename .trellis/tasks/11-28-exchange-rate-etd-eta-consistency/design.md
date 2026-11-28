# 技术设计（Design）

## 1. 发票数据库约束迁移与 Ent Schema

- **Schema & 正式迁移（`server/migrations/20261128090000_finance_invoice_inherit_bill_exchange_rate.sql`）**：
  - 删除并重建 `finance_invoices_exchange_snapshot_consistency`：
    `(status = 'CANCELLED' AND exchange_rate IS NULL AND exchange_rate_source IS NULL AND exchange_rate_date IS NULL AND base_currency_amount IS NULL) OR (exchange_rate IS NOT NULL AND exchange_rate_source IS NOT NULL AND base_currency_amount IS NOT NULL)`。
  - 允许跨汇率/跨日期合开账单时 `exchange_rate_date IS NULL`，且允许表头 `base_currency_amount` 精确等于分摊折本币之和而免于 `ROUND(total * rate, 8)` 舍入差异拒绝。
  - 更新 `server/internal/data/ent/schema/finance_invoice.go` 与 `finance_invoice_schema_test.go`，重新运行 `go -C server generate ./...` 并应用 `pnpm run migrate:dev`。

## 2. 发票继承账单行汇率与本位币（`biz/finance_invoice_registration.go`、`data/finance_invoice_registration.go`）

- `buildRegistrationInvoices` 移除 `uc.exchangeRate.ResolveRate(..., r.InvoiceDate)`。
- 每条分摊 `a.Fees` 读取对应账单行 `l`：校验 `l.ExchangeRate > 0 && l.BaseCurrencyAmount > 0`；全额开票取 `l.BaseCurrencyAmount`，部分开票取 `l.BaseCurrencyAmount * f.Amount / l.TotalAmount`（`RoundBank(8)`），累加得 `inv.BaseCurrencyAmount`。
- 新增 `deriveInvoiceHeaderExchangeRate(inv, allocatedLines, baseTotal)`：与 `deriveBillHeaderExchangeRate` 同口径，单汇率沿用原快照（全空来源桩场景兜底 `DERIVED`），多汇率取 `baseTotal / inv.TotalAmount` 4 位舍入、`DERIVED`、`ExchangeRateDate = nil`、`ExchangeRateSettingID = nil`。
- `SaveRegistrations` 修复 Create/Update 对空指针 `ExchangeRateDate` 与 `ExchangeRateSettingID` 的写入：Create 改为 `SetNillableExchangeRateDate`，Update 显式分支 `Set` / `Clear` 避免解引用 panic 或修订残留旧值。

## 3. 改航期冻结已建账费用与释放自动补刷（`data/fee_protected_fact.go`、`data/fee_rate_refresh.go`、`data/finance_bill_write.go`、`data/finance_bill_fees.go`）

- 新增 `feeHasActiveBillLine(ctx, client, feeID)` 检查是否存在 `active = true` 的有效账单行；`refreshFeeRatesForOrders` 改为命中 `feeHasActiveBillLine` 即冻结跳过。
- 新增 `refreshReleasedFeeRates(ctx, tx, organizationID, actorID, feeIDs, trigger)`：
  1. 在既有事务与锁序（「Order 升序 → Bill → OrderFee 升序」，`Delete` 与 `UpdateFees` 均已预先按序锁定来源订单并随后锁定目标费用）内执行；
  2. 逐笔筛选：跳过订单已锁单（`LockedAt != nil`）、非生效增额费用（`SupersededByRequestID != nil || EconomicEffect == DECREASE`）、`MANUAL` 手工汇率及仍存在 `active = true` 账单行的费用；
  3. 计算所属订单当前取汇率日 `rateDay := orderRateDayOf(order)`，若 `fee.ExchangeRateDate == rateDay` 则未落伍直接跳过（不触发周汇率查询）；
  4. 对 `fee.ExchangeRateDate != rateDay` 的费用先集中解析并缓存新周汇率（任一缺失直接返回带元数据的 `ErrExchangeRateMissingForDate` 使事务整体回滚，确保删账单/移费用不产生半成功状态）；
  5. 全部成功后写回新汇率、来源、取汇率日、设置 ID、本位币金额并按订单递增 `FeeContentVersion` 与写审计（避免重复递增已由调用方递增的费用 `Version`，或统一保证 `Version + 1`）。
- 仅在 `finance_bill_write.go:Delete` 与 `finance_bill_fees.go:UpdateFees`（有移除费用时）释放占有后调用 `refreshReleasedFeeRates`。

## 4. 资金流水权限放开与全站缺汇率元数据

- **资金流水手工汇率权限**：创建与核销补差额入口在校验 `access.FinanceCashflowCreate` 后直接允许传 `ExchangeRateOverride`（不再检查 `FinanceExchangeRateUpdate`）；后端保持 `validExchangeRate` 4 位小数规则。
- **全站缺汇率场景元数据**：`biz/exchange_rate.go` 增加 `scene` 常量（`FEE` / `CASHFLOW` / `COMMISSION`）与 `NewExchangeRateMissingForScene` / `wrapExchangeRateMissingForScene`，`finance_cashflow.go`、`finance_commission_monthly.go`、`order_fee.go` 统一包裹，HTTP 出口（`server/error.go`）与批量组白名单（`settlement_bill.go`）放行 `scene`。

## 5. 前端改造与共享特征模块

- `web/src/requestErrorConfig.ts`：按 `metadata.scene`（与 `direction`、`currency`、`week_start`）生成分场景缺汇率提示。
- 新增共享特征 `web/src/features/finance/rate-source/index.ts` 并登记 `.trellis/spec/web/frontend/capability-navigation.md`，`billRateSource.ts` 委托复用；更新 `invoices/index.tsx`、`InvoiceDetailModal.tsx`、`cashflows/index.tsx` 移除 `'BASE_CURRENCY'` 死判断与静默日期回退。
- `cashflows/index.tsx` 去掉手工汇率输入框 `access.canUpdateExchangeRates` 条件并对齐 4 位小数校验。
