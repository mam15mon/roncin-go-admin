# 财务中行汇率买卖价口径对齐、提成详情展示与台账聚合优化（PRD）

## 1. 背景与调研证据

1. **海管家线上口径核对（2026-11-29 使用 `rea` 实测）**：
   - **汇率方向口径为「应收 = 现汇买入价、应付 = 现汇卖出价」**：自然周配置与银行结购汇口径一致。财务可在发布前按业务需要微调。
   - **当前系统反向缺陷**：现行中行同步抓取（`exchange_rate_fetch.go`）、国际直盘/交叉盘换算说明（`exchange_rate.go`）、Excel 导入模板（`exchange_rate_excel.go`）及前端列表/同步/导入弹窗（`ExchangeRatesPanel.tsx`、`ExchangeRateSyncModal.tsx`、`ExchangeRateImportModal.tsx`）把应收绑成「现汇卖出价」、应付绑成「现汇买入价」，与实际业务口径相反。
   - **已对齐项确认**：海管家「汇率类型时间标准」首位为 `ETD/ETA/班列日期`，仅维护自然周 `汇率(折本币)`，与系统现有设计一致。

2. **提成申请详情暴露原始用户 UUID**：
   - `CommissionApplicationDetailModal.tsx` 中「提交人 / 时间」「决策人 / 时间」直接拼接了 `submittedBy` 与 `decidedBy`（UUID），服务端 `FinanceCommissionApplication` 也未返回操作人姓名，`paidBy` 同理未展示姓名。

3. **两处纯日期错带 `00:00:00`**：
   - `ExchangeRateImportModal.tsx` 预检表格「生效周」列直接调用 `formatDate(r.effectiveFrom)`（缺 `'date'`），显示出 `00:00:00`。
   - `CommissionRuleRosterModal.tsx` 「记录时间」列调用 `formatDate(record.effectiveFrom)`，既漏传 `'date'` 又与左列「有效区间」重复。

4. **账单与资金流水列表汇总性能与快照一致性隐患**：
   - `finance_bill.go:List` 与 `finance_cashflow.go:ListScoped` 未包裹 `withReadSnapshot`，且在 Go 内存中拉取筛选范围内全量核销/对冲分摊行逐条扣减计算未结清本位币与逾期应收本位币；数据量增大后有内存/耗时膨胀和并发快照不一致风险。

5. **独立打开核销工作台默认币种写死 `'CNY'`**：
   - `VerificationWorkbench.tsx` 未从上文账单/流水跳转时固定默认 `'CNY'`，非人民币本位币公司新建核销需每次手动切换币种。

---

## 2. 目标与范围

- **包含**：
  1. **中行同步 / 交叉盘 / 模板 / 前端口径统一**：按海管家真实口径改为 **应收汇率 = 现汇买入价（Bid）、应付汇率 = 现汇卖出价（Ask）**；同步调整「买卖点差」列公式与倒挂判断；一次性更新 Excel 导入模板表头与提示（不加兼容分支）。
  2. **提成申请操作人姓名投影**：Proto `FinanceCommissionApplication` 新增 `submitted_by_name`、`optional decided_by_name`、`optional paid_by_name`，后端批量解析用户姓名，前端详情弹窗展示姓名及已发放信息，彻底消除 UUID 渲染。
  3. **日期展示修正**：修复汇率导入预检表与提成名单弹窗两处纯日期展示（`'date'` 精度，`YYYY-MM-DD`）。
  4. **台账汇总 SQL 聚合与一致读快照**：`finance_bill.go:List` 和 `finance_cashflow.go:ListScoped` 纳入 `withReadSnapshot`，并将核销/对冲未结清扣减与逾期扣减下推为 SQL 聚合。
  5. **核销工作台默认币种**：默认优先取 `currentOrganization.baseCurrency`，缺失时回退 `'CNY'`。

- **不包含**：
  - 不修改数据库中已落库的历史周汇率记录及已发生单据快照；
  - 不触碰既有未跟踪目录 `.trellis/tasks/11-24-finance-workflow-audit/`。

---

## 3. 验收标准

1. 中行同步预览（含直盘、历史牌价、中行 HTML/新浪 JSON 与非 CNY 交叉盘）对所有外币默认回填 `arRate = 现汇买入价`、`apRate = 现汇卖出价`（正常牌价下 `ar < ap`），买卖点差列在 `ap >= ar` 时呈正向收益安全垫、`ar > ap` 时标为倒挂；导入模板与说明页口径一致。
2. 打开提成申请详情弹窗时，提交人、决策人及已发放状态的发放人均显示中文姓名或 `-`，页面不出现用户 UUID。
3. 汇率批量导入预检表的「生效周」与提成规则名单弹窗的生效日期均以 `YYYY-MM-DD` 展示，无 `00:00:00`。
4. 账单列表与资金流水列表的顶部统计汇总（含已核销/对冲扣减与逾期汇总）通过 PostgreSQL 真实集成测试验证，结果与改造前完全一致且在单次一致读快照内完成。
5. 非人民币本位币公司点击新建核销时，核销工作台默认币种自动选中当前公司 `baseCurrency`。
6. `make -C server api`、`pnpm run generate:web-client`、`pnpm run check:server`、`pnpm run check:web` 及真实 PostgreSQL 集成测试全部通过。
