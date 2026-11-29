# 实施记录（Implement Log）

已完成「全局汇率按 ETD/ETA 继承与财务链路一致性修复」全部变更：

1. **数据库与 Ent Schema 迁移**：
   - 更新 `server/internal/data/ent/schema/finance_invoice.go` 与 `finance_invoice_schema_test.go`，新增正式迁移 `server/migrations/20261128090000_finance_invoice_inherit_bill_exchange_rate.sql`，放宽 `finance_invoices_exchange_snapshot_consistency` 以支持多日期合开置空 `exchange_rate_date` 与多汇率分摊累加尾差；
   - 执行 `go -C server generate ./...`（已恢复 `server/go.sum`）与 `pnpm run migrate:dev` 完成建表迁移。
2. **发票继承账单行汇率与本位币快照**：
   - `biz/finance_invoice_registration.go` 移除按 `invoiceDate` 查周汇率，按逐费分摊占比继承账单行 `BaseCurrencyAmount` 并经 `deriveInvoiceHeaderExchangeRate` 推导表头汇率（单汇率沿用，多汇率 `DERIVED` 4 位加权汇率）；
   - `data/finance_invoice_registration.go` 修复新建/修订时可空 `ExchangeRateDate` 与 `ExchangeRateSettingID` 的更新清理。
3. **改航期冻结已建账费用与释放账单自动补刷**：
   - `data/fee_protected_fact.go` 新增 `feeHasActiveBillLine`，`data/fee_rate_refresh.go` 改为凡被有效账单行占用的费用改航期一律冻结汇率；
   - 新增 `refreshReleasedFeeRates`，在 `data/finance_bill_write.go`（`Delete`、`BILL_DELETED`）与 `data/finance_bill_fees.go`（`UpdateFees` 移除费用、`BILL_FEE_REMOVED`）释放占有后，对未锁单、非 `MANUAL` 且当前 ETD/ETA 已超前原汇率日期的费用自动补刷周汇率并写审计（订单无 ETD/ETA 时保留原快照，新周缺汇率则整体回滚并返回元数据）。
4. **资金流水放开 4 位小数手填汇率与全站缺汇率场景元数据**：
   - `service/settlement_cashflow.go`、`service/settlement_verification.go`、`service/settlement_bill_operations.go` 放开具备 `FinanceCashflowCreate` 权限的财务直接填写实际银行汇率；
   - `biz/exchange_rate.go` 新增 `scene`（`FEE` / `CASHFLOW` / `COMMISSION`），`biz/finance_cashflow.go` 与 `data/finance_commission_monthly.go` 补齐缺失周次元数据，`server/error.go` 与 `service/settlement_bill.go` 放行 `scene`。
5. **前端统一标签与校验提示**：
   - `web/src/requestErrorConfig.ts` 按 `scene` 分场景展示缺汇率提示；
   - 提取共享特征 `web/src/features/finance/rate-source/index.ts` 并更新 `billRateSource.ts`、`invoices/index.tsx`、`InvoiceDetailModal.tsx`、`cashflows/index.tsx`，清理 `'BASE_CURRENCY'` 死枚举与静默日期回退；
   - `cashflows/index.tsx` 移除 `canUpdateExchangeRates` 门禁并将手填汇率校验收紧为 4 位小数。
6. **规范与测试验证**：
   - 同步 `.trellis/spec/server/backend/{exchange-rate-single-rate,finance-invoice-registration}.md` 与 `.trellis/spec/web/frontend/capability-navigation.md`；
   - `pnpm run check:server`、真实 PostgreSQL 集成测试（`TestFeeRateRefresh|TestFinanceInvoice|TestFinanceBill|TestFinanceCashflow|TestFinanceCommission|TestFeeHasProtectedFinanceFact`，0 skip）与 `pnpm run check:web` 全部通过。

## 归档复核（2026-11-29 UTC）

`c89cbf41` 已交付发票继承账单行快照、航期变更与费用释放联动，以及资金流水手填汇率。`89a1dc46` 补齐差额核销手填、末笔尾差和展示，`882eddfe` 更新外币验收脚本并通过隔离 HTTP 复测。

- [x] 补齐同数值汇率、不同取汇率日期的发票合开。原先以两个 `7.2`、同一周设置、不同日期的 `WEEKLY` 账单行可复现错误继承。`0075518a` 统一账单与发票表头判定：汇率、来源、取汇率日期及设置 ID 全部一致时继承完整快照，有差异时使用加权 `DERIVED` 汇率并清空日期与设置 ID。
- 修复分支的独立 PostgreSQL 18 集成测试通过 11 个顶层测试、52 个子测试，0 跳过。`pnpm run check:server` 全量后端门禁通过。
- 合并提交 `11d087c1` 上使用仅监听私有 Unix socket 的临时 PostgreSQL 18.6 重跑账单建账与改费、发票登记与修订、跨日期合开及结算汇总。11 个顶层集成测试、35 个子测试通过，0 跳过。另有 2 个领域层表头汇率单测及其 11 个子测试通过。
- 合并后联合 `pnpm run check:fast` 退出码为 0，`check:server` 含 Go 测试、`vet` 与漏洞扫描均通过，前端门禁通过。联合门禁不注入数据库连接，真实 PostgreSQL 证据来自上述独立复核。`git diff --check` 通过。
