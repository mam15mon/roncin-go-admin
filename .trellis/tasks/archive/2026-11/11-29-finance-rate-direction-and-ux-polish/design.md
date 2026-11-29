# 技术设计（Design）

## 1. 中行同步与买卖价口径统一（应收 = 现汇买入价，应付 = 现汇卖出价）

- **行情抓取与解析（`server/internal/data/exchange_rate_fetch.go`）**：
  - `parseSinaBankForexQuotes`：改为 `ARRate: buy, APRate: sell`。
  - `parseBOCHtmlQuotes`：改为 `ARRate: buy, APRate: sell`，更新 `Detail` 为 `中国银行官方牌价（现汇买入/卖出价与中行折算价，/100 归一化）`。
  - `parseSinaDirectQuotes`：改为 `ARRate: bid, APRate: ask`，更新 `Detail` 为 `国际直盘 %s→%s（Bid→应收，Ask→应付）`。
  - `parseSinaForexHistoricalTable`：改为 `ARRate: buy, APRate: sell`。
- **非 CNY 组织交叉盘（`server/internal/biz/exchange_rate.go`）**：
  - `DeriveCrossQuotes` 保持交叉商式：
    - `ARRate = leg.ARRate.Div(baseLeg.APRate).RoundBank(4)`（即 `Rate(外币→CNY 买入价) ÷ Rate(本币→CNY 卖出价)`）
    - `APRate = leg.APRate.Div(baseLeg.ARRate).RoundBank(4)`（即 `Rate(外币→CNY 卖出价) ÷ Rate(本币→CNY 买入价)`）
    保证交叉换算后同样维持 `ar < ap` 买卖点差方向；更新注释、并同步更新 `server/internal/biz/exchange_rate_sync_test.go` 与 `server/internal/data/exchange_rate_fetch_test.go` 断言。
- **Excel 导入模板与行级校验（`server/internal/service/exchange_rate_excel.go`、`server/internal/biz/exchange_rate_import.go`）**：
  - 按 `AGENTS.md` 上线前不兼容历史配置约定，一次性替换模板表头为 `应收汇率（现汇买入价）`、`应付汇率（现汇卖出价）`，同步更新模板说明文案与 `exchange_rate_import.go` 错误提示文案；核对 `ExchangeRateImportTemplateVersion` 与测试夹具是否需同步。
- **前端界面与买卖点差逻辑**：
  - `web/src/pages/finance/exchange-rates/components/ExchangeRatesPanel.tsx`：列标题与表单 `extra` 更新为 `应收汇率（现汇买入价）` / `应付汇率（现汇卖出价）`。
  - `web/src/pages/finance/exchange-rates/components/ExchangeRateImportModal.tsx`：预览表列标题改为 `应收汇率（买入价）`、`应付汇率（卖出价）`。
  - `web/src/pages/finance/exchange-rates/components/ExchangeRateSyncModal.tsx`：列标题与 `placeholder` 对调；第 565–618 行「买卖点差」列公式改为 `const diff = ap - ar`，Tooltip 改为「应付汇率（卖出价）与应收汇率（买入价）之差。正数表示正常保守记账点差，负数表示买卖倒挂风险。」；同步更新 `ExchangeRateSyncModal.test.tsx`。
- **规范同步**：同步更新 `.trellis/spec/server/backend/exchange-rate-single-rate.md`。

---

## 2. 提成申请操作人姓名投影（消除 UUID 暴露）

- **Proto 契约（`server/api/finance/v1/settlement.proto`）**：
  - `FinanceCommissionApplication` 新增字段：
    - `string submitted_by_name = 23;`
    - `optional string decided_by_name = 24;`
    - `optional string paid_by_name = 25;`
  - 执行 `make -C server api` 与 `pnpm run generate:web-client`。
- **领域与仓储（`biz/finance_commission_application.go`、`data/finance_commission_application.go`、`service/settlement_commission_application.go`）**：
  - 领域结构增加 `SubmittedByName string`、`DecidedByName *string`、`PaidByName *string`。
  - `fillApplicationDisplayNames` 在现有批量用户查询中一并收集 `SubmittedBy`、`DecidedBy`、`PaidBy`（跳过 `uuid.Nil`）一次 `User.IDIn(...)` 查询回填，不引入 N+1；`GetMyApplication` 如共用同一详情弹窗则按需复用回填（不泄露他人/跨组织外的信息）。
  - `commissionApplicationToAPI` 透传上述 3 个字段；补齐 `settlement_commission_application_test.go` 与集成测试断言。
- **前端展示（`web/src/pages/finance/commissions/components/CommissionApplicationDetailModal.tsx`）**：
  - 提交人显示 `application?.submittedByName || '-'`；
  - 决策人显示 `application?.decidedByName || '-'`；
  - 若 `application?.paidAt || application?.paidByName` 存在，补充展示「发放人 / 时间」；绝不再将 `submittedBy` / `decidedBy` UUID 直接渲染给用户；补充对应单测。

---

## 3. 两处纯日期格式修复

- `web/src/pages/finance/exchange-rates/components/ExchangeRateImportModal.tsx`（第 214–219 行）：
  - `${formatDate(r.effectiveFrom, 'date')} ~ ${formatDate(r.effectiveTo, 'date')}`。
- `web/src/pages/finance/commissions/components/CommissionRuleRosterModal.tsx`（第 82–86 行）：
  - 将「记录时间」列明确为「生效日期」并使用 `formatDate(record.effectiveFrom, 'date')`（或结合测试确认是否直接移除重复列）。

---

## 4. 账单与资金流水列表汇总 SQL 聚合与一致读快照

- **账单列表（`server/internal/data/finance_bill.go` `List`）**：
  - 用 `r.data.withReadSnapshot(ctx, ...)` 包裹计数、汇总及当前页查询，保证与列表行处于同一数据库快照。
  - 将两段内存明细扫描扣减改为 SQL 聚合（参考 `finance_report_aging.go` 分表聚合法，避免核销表与对冲表直接 join 产生笛卡尔乘积）：
    1. 对 `summaryPredicates` 命中的账单：按 `fb.base_currency` 分组分别聚合 `SUM(fva.bill_base_amount)` 与 `SUM(fna.base_currency_amount)`（可通过复用条件构建器生成的子查询或 `WHERE bill_id IN (...)` 聚合）；
    2. 对 `overduePredicates` 命中的账单：仅在 `len(overdueSummaryRows) > 0` 时按 `fb.base_currency` 聚合扣减已核销与已对冲本位币，之后继续执行负值钳零检查。
- **资金流水列表（`server/internal/data/finance_cashflow.go` `ListScoped`）**：
  - 用 `r.data.withReadSnapshot(ctx, ...)` 包裹；
  - 将 `client.FinanceVerificationAllocation.Query().Where(allocation.HasCashflowWith(p...)).All(ctx)` 改为 SQL `GROUP BY fc.base_currency` 聚合 `SUM(fva.cashflow_base_amount)` 后扣减 `bucket.UnverifiedBaseAmount`。
- **验证**：运行并按需补充 `finance_bill*`、`finance_cashflow*` 真实 PostgreSQL 集成测试，对比分币种未核销与逾期汇总结果与改造前完全一致。

---

## 5. 核销工作台默认币种对齐当前公司本位币

- `web/src/features/finance/verification-workbench/VerificationWorkbench.tsx`（第 163–169 行）：
  - 读取 `initialState?.currentUser?.currentOrganization?.baseCurrency`，将 `Scope.currency` 初始值改为：
    ```ts
    currency:
      effectiveInitialContext?.currency ??
      initialState?.currentUser?.currentOrganization?.baseCurrency ??
      'CNY',
    ```
  - 补充 `VerificationWorkbench.test.tsx` 单测，验证当前组织为 `USD` 且未传 `initialContext` 时默认币种为 `'USD'`。

---

## 6. 全量验证命令

```bash
make -C server api
pnpm run generate:web-client
pnpm run check:server
pnpm run check:web
# 注入数据库环境变量后运行真实 PostgreSQL 集成测试（0 SKIP）：
node --env-file-if-exists=.env.local -e "const { spawnSync } = require('node:child_process'); const dsn = process.env.RONCIN_INTEGRATION_DATABASE_SOURCE || process.env.DATABASE_SOURCE || ''; const r = spawnSync('go', ['-C', 'server', 'test', '-v', '-run', 'TestExchangeRate|TestFinanceBill|TestFinanceCashflow|TestFinanceCommission', './internal/data'], { stdio: 'inherit', env: { ...process.env, RONCIN_INTEGRATION_DATABASE_SOURCE: dsn } }); process.exit(r.status ?? 1);"
```
