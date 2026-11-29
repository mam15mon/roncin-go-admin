# 技术设计（Design）

## 1. OTel 漏洞升级

将 `server/go.mod` 中 `go.opentelemetry.io/otel`、`sdk`、`trace`、`exporters/otlp/otlptrace/otlptracegrpc`（及其间接依赖 `metric`、`otlptrace`）统一升级至 `v1.47.0` 并运行 `go -C server mod tidy`，修复 `GO-2026-6974` 和 `GO-2026-6975`。

## 2. 费用台账 10 个独立 AND 筛选

1. **Proto 契约（`server/api/finance/v1/settlement.proto`）**：
   - `ListFeeLedgerRequest` 新增 29–38 号字段：`order_no`、`house_no`、`fee_name`、`invoice_no`、`consignee`、`shipper`、`sales_name`、`operator_name`、`vessel_name`、`voyage_no`。
2. **领域与服务校验**：
   - `biz.FeeLedgerFilter` 新增对应字段；`ListFeeLedger` 对各字段 `strings.TrimSpace`，并校验 `utf8.RuneCountInString(...) <= 100`。
   - `service/settlement_fee_ledger.go` 透传这 10 个字段。
3. **数据层谓词（`server/internal/data/settlement.go`）**：
   - 抽取费用科目关键词匹配辅助函数 `feeLedgerFeeNamePredicate(organizationIDs, keyword)`，供 `filter.Keyword` 与 `filter.FeeName` 共用，避免重复逻辑。
   - `HouseNo`：匹配未作废 `SeaHouseBill`（当前公司 scope）或空运活动分单 `airOrderNumberContainsFold(filter.HouseNo, true, false)`。
   - `InvoiceNo`：沿 `FinanceBillLine -> FinanceInvoiceFeeAllocation -> FinanceInvoiceBill(active=true) -> FinanceInvoice(status=ISSUED)` 匹配 `TaxInvoiceNo` 或 `RecordNo`。
   - `Consignee` / `Shipper`：复用订单 `consignee_short_name`/`consignee_search_keywords` 与 `shipper_short_name`/`shipper_search_keywords`。
   - `SalesName` / `OperatorName`：按对应角色 `SALES` / `OPERATOR` 关联 `OrderPersonnel -> User(display_name / search_keywords)`。
   - `VesselName` / `VoyageNo`：若任一非空，组合进同一条活动 `SeaMasterBillOrderLink -> SeaTransportExecution` 谓词，确保两者同时填写时命中同一航程。
4. **前端改造**：
   - `web/src/pages/finance/fees/index.tsx`：移除 `||` 短路，10 个条件与 `keyword` 全部独立传参；移除空壳 `onImport`。
   - `web/src/pages/finance/fees/components/FeeLedgerSearchFilter.tsx`：`businessType` 选项收敛为 `SE/SI/AE/AI`，同步更新收发货人提示文案为简称/拼音。
