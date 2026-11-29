# 账单继承费用汇率与本位币快照（PRD）

## 1. 背景与问题

1. **业务规则与建账汇率口径割裂**：
   - 订单费用的折本币汇率已按公司核心规矩确立：**出口订单按 ETD、进口订单按 ETA** 定位所属自然周汇率，或由有权限人员显式手工锁汇（`MANUAL`），并在改航期时联动更新未受保护费用。
   - 但现行账单（`Create` / `PreviewBatch` / `CreateBatch`）在建账时统一忽略费用已固化的汇率与本位币快照，改为按服务端北京时间当天（`bill_date`）重新查询本周周汇率，并强行用这一个汇率覆盖整张账单所有明细的折本币金额。
2. **引发的实际痛点**：
   - 历史航期订单（如 9 月开船、费用与汇率齐全）在后续某周（当周汇率尚未维护时）点「费用转账单」会被「汇率日期未命中生效汇率，请先维护汇率」直接拦死，报错也未提示是当日缺汇率，极其反直觉。
   - 同一笔费用在经营利润表按 ETD/ETA 汇率计本币，进入账单和提成却随财务建账按钮日期漂移；财务手工锁汇在费用上生效，建账时却被周汇率覆盖；应收/应付不同周建账还会凭空产生建账时间差。

## 2. 目标与范围

- **包含**：
  - 建账预览、普通建账、对冲建账与单张建账（`PreviewBatch`、`CreateBatch`、`Create`）不再按 `bill_date` 查询周汇率；每条账单行直接继承来源费用已固化的 `exchange_rate`、`exchange_rate_source`、`exchange_rate_date`、`exchange_rate_setting_id`、`base_currency_amount`。
  - 账单头 `base_currency_amount` 等于所有活动账单行 `base_currency_amount` 之和；当所有活动行汇率一致时，头汇率摘要继承该一致快照；当合单包含不同汇率的费用时，头汇率为 `base_currency_amount / total_amount` 的 4 位加权参考汇率，`exchange_rate_source = "DERIVED"`，`exchange_rate_date` 与 `exchange_rate_setting_id` 置空。
  - 账单增删费用（`UpdateFees`）保留既有活动行快照、新增行继承新加入费用快照并重算头汇总；`bill_date`、到期日与账期仍维持原有规则。
  - 对冲分摊（`planBatchFinanceNettings`）与账龄报表（`agingReportSource`）统一使用 `bill.base_currency_amount` 为基准按比例计算，消除多汇率合单下按头汇率乘算产生的尾差。
  - 正式数据库迁移、Ent Schema、Protobuf 契约、生成客户端、前端账单列表/详情/编辑/导出展示及规范文档同步对齐。
- **不包含**：
  - 不改变发票登记按开票日取汇率、资金流水按交易日取汇率的既有口径；
  - 不改变订单费用按出口 ETD / 进口 ETA 取汇率的口径与改航期联动边界；
  - 不触碰工作区既有未提交目录 `.trellis/tasks/11-24-finance-workflow-audit/`。

## 3. 验收标准

1. 当周未维护任何汇率记录时，含历史 ETD/ETA 有效汇率的订单费用仍可正常预览并批量建账，不报 `FEE_EXCHANGE_RATE_MISSING`。
2. 同汇率费用建账后，账单头与明细行精确保留费用汇率、来源、生效日期及设置 ID；不同汇率费用合单时，头本位币严格等于明细本位币之和，头汇率显示加权参考汇率与 `DERIVED`（前端展示「加权」），明细列展示各行独立汇率与汇率日期。
3. 增删费用时既有行与新增行各自保持来源汇率并动态重算头加权汇率；对冲与账龄余额折本币与 `bill.base_currency_amount` 完全自洽。
4. `pnpm run check:server` 与 `pnpm run check:web` 全部通过。
