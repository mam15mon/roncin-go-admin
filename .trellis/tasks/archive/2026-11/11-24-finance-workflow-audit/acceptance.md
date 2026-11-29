# 财务业务流程隔离验收

基线为 `077e644f`。本轮在 2026-11-29 UTC（北京时间 11 月 30 日）执行，使用独立 PostgreSQL 18.6 实例、绑定验收端口的 Go 和 Vite 服务、Playwright 1.62.1 Chromium。运行仓库脚本时使用基线的临时 checkout，隔离验收账号、配置、CNY 与 USD 数据库均为一次性夹具。日常开发数据库未被访问。

## 执行方式

- 在临时 checkout 执行 `pnpm --dir web build` 和 `node scripts/stage-web-assets.mjs`，为既有浏览器用例准备 Go 同域静态资源。
- 以临时 PostgreSQL 管理连接、验收账号和 `RONCIN_ACCEPTANCE_WEB_PORT=18081` 执行 `pnpm run acceptance:finance:disposable`。先迁移 CNY 库并运行真实 PostgreSQL 集成测试，再运行应收、应付和 Chromium，最后用新 USD 库验收外币链路。
- 修复后执行 `pnpm run acceptance:finance:disposable -- --runtime-only`，退出 0。CNY 应收、应付 HTTP 和原 Chromium 用例 1 例通过。新 USD 库的外币 HTTP 全链路通过。编排验证两个数据库及对应角色已回收，此次结果覆盖双库运行链路。
- 另建补验库，运行 `go -C server run ./cmd/migrate -dir migrations`、`go -C server run ./cmd/bootstrap-admin` 和 `go -C server build -o <隔离目录>/supp-server ./cmd/server`，在独立端口运行该二进制与 `pnpm --dir web exec vite --mode test --port 18083 --strictPort`。通过一次性 `node web/audit-finance-probe.mjs` 用正常财务会话执行真实 HTTP 与 Chromium 抽验。
- 在另一个全新 USD 库运行 `pnpm run acceptance:finance:foreign-currency` 复测修正后的外币断言。运行 `node --check scripts/acceptance-finance-foreign-currency.mjs`、`git diff --check` 和 `pnpm run check:fast`。
- 另在全新 CNY 库用 Go 同域入口执行 `pnpm run acceptance:finance`，承载人民币应收、应付的真实 HTTP 和已有 Playwright 用例。修复版重复构建并隔离复测，该命令最终退出 0。
- 收付登记修复后运行 `pnpm --dir web exec vitest run src/pages/finance/cashflows/cashflow-partner-quick-create.test.tsx src/pages/finance/cashflows/cashflow-save.test.tsx src/pages/finance/cashflows/cashflow-verification-flow.test.tsx`，3 套 11 例通过。修改文件的 `pnpm --dir web exec biome check src/pages/finance/cashflows/index.tsx tests/e2e/finance-bill-batch.e2e.ts` 及 `antd lint web/src/pages/finance/cashflows/index.tsx --format json` 均通过。

`pnpm run check:fast` 退出 0，覆盖前后端门禁。前端 601 套、3,083 例通过，仓库既有 1 套、11 例跳过。收付登记变更后的 `pnpm run check:web` 退出 0，计数一致。Go 夹具修复后的 `pnpm run check:server` 退出 0，含 Go 测试、vet、Proto lint、架构和漏洞检查。前端的既有跳过与一次性数据库集成测试的无跳过要求分别记录。

`python3 .trellis/scripts/task.py validate .trellis/tasks/11-24-finance-workflow-audit` 通过。两份既有上下文清单引用的账单币种规范超出自动注入上限，校验给出了截断提示。`git diff --check` 通过。

### 一次性编排的数据库门禁

基线 `pnpm run acceptance:finance:disposable` 在第一阶段执行 `go -C server test -p 32 -timeout 40m -v ./internal/data -count=1`，真实 PostgreSQL 顶层用例 521 通过、5 失败、1 跳过，编排退出 1 并验证临时库与角色已回收。第一阶段后续 HTTP、浏览器和第二阶段 USD 当次未启动。基线输出中，账单与流水分摊、批量对冲、台账筛选汇总、报表和提成月度累计等相关 PostgreSQL 用例已通过。

| 基线失败或跳过 | 复现与诊断 |
| --- | --- |
| `TestBillingUnitCatalogColdStartPostgres` | 夹具只应用 SQL，第一次读取时未执行正式 `cmd/migrate` 所做的检索键回填，`GONGJIN`、`GJ`、`TUOPAN`、`TP` 查询为空。随后第一次回填被误判为重复迁移改变记录。 |
| `TestOrderClosurePendingCorrectionReadinessPostgres`、`TestOrderClosurePendingCorrectionClosedWorkflowPostgres`、`TestOrderClosurePendingCorrectionOrderedConcurrencyPostgres` | SI 夹具被赋予出口流程 `DOCUMENT_RELEASED`，写入时触发 `orders_import_flow_applicability_check`，未到达待补审断言。 |
| `TestSettlementDoesNotReviewOrLockOrdersPostgres` | 两个子场景的账单创建人是未落库 UUID，触发 `finance_bills_users_created_finance_bills`，未到达核销与订单锁断言。 |
| `TestOrderAttachmentOSSLive` | 包级运行输出「未开启真实 OSS 验证」。该用例需显式开启 `RONCIN_OSS_LIVE_TEST=1` 并向专用 OSS Bucket 执行写、覆盖检查、读、删。本轮没有获授权的专用真实 OSS 配置，未验证该场景。编排对顶层跳过执行零容忍。 |

`4cd65799` 在三个 Go 集成测试文件校准夹具，保留业务断言。计费单位读取前执行生产入口的回填步骤。SI 订单保留正式迁移允许的进口流转值，费用审核后重读最新订单。真实账单引用夹具中已创建的用户。

使用另外两套隔离库复测，五个失败用例和五个相邻用例都通过，顶层无跳过。迁移包执行关闭顺序、公司边界、财务快照及冷启动等 34 个顶层用例，也无跳过。

```bash
go -C server test -p 32 -timeout 10m -count=1 -v ./internal/data -run '^Test(BillingUnitCatalog(ColdStart|UpgradeAndSeed)Postgres|OrderClosure(PendingCorrection(Readiness|ClosedWorkflow|OrderedConcurrency)|BeforeReviewAndBilling)Postgres|SettlementDoesNotReviewOrLockOrdersPostgres|FinanceBillBusinessStatusFilterPostgres|FinanceBillBatchNettingCreatePostgres|FinanceBillCashflowSettlementAggregatesPostgres)$'
RONCIN_POSTGRES_MIGRATION_TEST=1 go -C server test -p 32 -timeout 10m -count=1 -v ./internal/platform/migration
```

当时完整无跳过门禁仍缺真实 OSS 验证，任务保留为 `in_progress`。运行复验及定向回归的覆盖范围见上文。

## 已确认的验收缺陷

基线外币脚本将 EUR→USD 周汇率从费用快照 `1.10000000` 改到 `1.22000000` 后登记 100 EUR 发票。HTTP 返回汇率 `1.10000000`，符合实际发票继承来源账单行的契约，脚本按旧期望在登记后中断。

`scripts/acceptance-finance-foreign-currency.mjs`（`882eddfe`）保留周汇率变动，校验实际发票继承来源账单行汇率、来源、日期、设置标识及 110 USD 本位币金额，后续重查仍为 `1.10000000`。相邻正常链路的真实 HTTP 复测也核对了实际收款 40 EUR 按 `1.25000000` 折 50 USD，核销账面分摊 44 USD、流水分摊 50 USD、汇差 6 USD，月度预估 4.40 USD／35.20 CNY。组合建账两票与两笔差额核销的回滚、重放及报表对账也通过。

基线 CNY 浏览器用例在收付管理打开「登记资金流水」后，找不到名为「往来结算单位」的弹窗控件。页面快照显示该标签被关联到台账筛选下拉，弹窗下拉未取得可访问名称。列表与弹窗的 Ant Design 表单字段共用默认标识。`web/src/pages/finance/cashflows/index.tsx` 为登记表单指定独立名称。

复测曾在前置录费步骤偶发中断，按科目名称点选后行上仍未显示费用代码。`web/tests/e2e/finance-bill-batch.e2e.ts` 改成在当前行内按唯一费用代码检索并选中，保留原行代码、名称、金额和保存断言。两处改动在 `ae8f09ba`。使用新库重跑后，原「往来结算单位」定位通过并实际提交。相邻的录费、建账、登记发票、核销和提成预估操作完成。

## 人民币主链路

| 入口 | 办理条件 | 真实 HTTP 结果 |
| --- | --- | --- |
| 海运订单费用与费用台账 → 批量建账 → 登记发票 | 当前公司有效未建账应收费用，同客商同币种及有效结算账户，已有开票资料 | 两条费用进入同一账单，按非默认抬头登记两行发票。并发同键重放返回同一账单，竞争键被拒绝。已有账单占用时拒绝改费、删费和再次建账，删除未核销的独立样本账单后恢复可建账。 |
| 应收账单与收款流水 → 核销 | 账单已开票，流水方向、结算单位、币种匹配 | 40.00 + 85.00 CNY 分两次核销，验证部分与全额、超额拦截、流水及核销并发幂等。按依赖倒序删除后余额恢复，应收提成预估在首次核销后为 4.00 CNY。 |
| 应付费用 → 应付账单 → 登记已取得发票 → 付款核销 | 供应商结算账户可用，先登记发票，已登记付款为应付 | 账单与付款均为 88.00 CNY，反向收款流水核销被拒绝。正常付款核销后状态为完成，费用、账单与流水回读一致。 |

既有 Chromium 用例 1 例通过（54.2 秒）。通过按钮录费、锁定、建账、登记收款、开票、全额核销，核对费用、账单和核销各 125.00 CNY，发票手填税额 7.89 CNY，员工提成预估 12.50 CNY。已建账费用的再次建账被拒绝。用例还覆盖发票台账、信用配置入口、四个报表的桌面与窄屏汇总、利润 CSV 下载，以及 Go 同域页面的生产脚本、鉴权 API 与缺失静态资源 404。

## 普通财务角色补验

以在两家公司均入组的普通财务专员登录。该角色由公司财务相关权限构成，用户管理接口返回 403。测试订单、费用、客商和结算账户由隔离管理员备妥，后续财务操作使用专员会话。

| 入口 | 办理条件 | 实测结果与证据 |
| --- | --- | --- |
| 费用明细 → 账单管理 → 免票 | 当前 USD 公司下同单位的有效未建账 EUR 费用，配同币种收款账户 | 真 HTTP 查询命中 120 EUR 费用，两次预览后建账。标记免票后重查详情返回免票标记人中文姓名。Chromium 账单详情显示同一姓名。 |
| 核销管理 → 新建核销 | 有创建核销权限，无传入账单/流水来源 | Chromium 在 USD 公司默认 USD，在 CNY 公司默认 CNY。核销日期呈现北京时间当日纯日期。 |
| 账单详情 → 去核销 | 同公司账单有效免票且有可核销余额 | Chromium 预填应收方向、结算单位、EUR 并勾选来源账单。 |
| 收付管理 → 流水行去核销 | 同公司 EUR 收款流水未分配、账单已免票且仍有余额 | Chromium 预填应收方向、结算单位、EUR 并勾选来源流水，勾选账单后自动分配 50 EUR。提交 POST 返回 200，账单 120 EUR 部分核销 50 EUR 后余 70 EUR。 |
| 费用对冲建账 | 同公司、同结算单位、同币种的一笔 70 EUR 应收与一笔 40 EUR 应付 | 真 HTTP 预览显示抵销后应收 30 EUR。正式创建原子生成双方账单和 40 EUR 对冲单。重查应收余 30 EUR，应付余 0。 |
| 费用、账单、收付、核销与对冲台账 | 部分核销与对冲已生效，按夹具结算单位筛选 | 核对 Chromium 行和底栏已采纳合计与真 HTTP `matchedSummary`。账单按方向显示应收 190.00 EUR／231.80 USD、应付 40.00 EUR／48.80 USD。收付及核销分别显示应收 50.00 EUR／61.00 USD。对冲显示 40.00 EUR／48.80 USD。费用底栏正常显示筛选计数。 |
| 财务报表 → 利润分析图、利润报表、实际收付款报表、账龄表 | 普通财务角色具有报表读取权限，查询限定当前公司 | Chromium 四个入口均显示完整筛选汇总。真 HTTP 查得部分核销账龄余额 70 EUR、流水原币合计 50 EUR，实际收付款行展示纯交易日期。 |
| 顶栏公司切换 | 两公司均有真实成员资格和财务角色，从 USD 切至 CNY | Chromium 使用顶栏切换，原公司账单从列表消失。原公司账单详情、核销账单候选、建账预览分别返回 404、403、403。 |
| 汇率管理 → Excel 批量导入预检 | 有汇率创建权限，使用正式模板，填入当周 EUR→USD 买卖价 | Chromium 上传 XLSX，真实预检返回 200 且 1 行通过，生效周显示起止纯日期。本次只预检。 |
| 员工工作台 → 月度申请 → 财务提成管理 | 独立普通员工在 CNY 公司有 13.00 元未纳入的手工奖励，财务专员具批准和发放权限 | 真 HTTP 预览、提交、整单批准与标记发放，申请回读为已发放、金额 13.00 CNY。Chromium「申请批次明细」显示提交人及财务决策、发放人的中文姓名，无用户 UUID。 |
| 提成管理 → 提成方案 → 员工名单 | USD 公司有启用方案与当前员工分配区间 | Chromium 打开名单管理，起止日期显示 `YYYY-MM-DD ~ YYYY-MM-DD`，没有午夜时间。 |

## 复用证据与覆盖边界

- `6c0b0e5e` 记录的台账与汇率专项验收保存了方向汇率、分摊和一致读快照的既有 PostgreSQL 证据。本轮补做了上述真实角色、操作入口及实测金额对照。
- 已归档的 `11-13-finance-reports/research/report-final-review.md` 记录报表半偶舍入、中点相邻值、日期、分页及公司范围的定向证据。本轮补做真实报表查询、浏览器汇总和利润 CSV 下载。
- 本轮 Chromium 主用例使用海运出口，没有重跑空运变体。提成方案只实测名单读取与纯日期，汇率导入只实测预检。驳回和重提、导入确认、红冲等非主链路没有在浏览器逐一办理。

## 关闭归档

按用户要求关闭归档。已完成隔离环境下人民币应收、应付与外币财务主链路的全链路验收，包括真实 HTTP 和海运出口 Chromium 操作。复核发现的两项缺口已修复并通过定向复核：账单详情结算记录分页（`8f31f16b`）与同汇率跨日期合开时的汇率快照判定（`0075518a`）。

专用真实 OSS Bucket 验证（`TestOrderAttachmentOSSLive`）未执行，完整无跳过门禁未通过。空运变体、提成申请驳回及重提、汇率导入确认和红冲等长尾路径未逐一手测。上述剩余验证按用户要求停止，直接关闭归档。
