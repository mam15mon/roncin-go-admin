# 修复费用台账独立筛选与后端 OTel 漏洞门禁（PRD）

## 1. 背景与问题

1. **费用台账存在“假独立筛选”与错误枚举选项**：
   - `web/src/pages/finance/fees/index.tsx` 将 `orderNo`、`houseNo`、`feeName`、`operatorName`、`salesName`、`invoiceNo`、`consignee`、`shipper`、`vesselName`、`voyageNo` 与 `keyword` 用 `||` 拼接为单一 `keyword` 参数传给服务端：同时填写多个条件时后续字段被静默丢弃，且服务端 `keyword` 并不覆盖分单号、发票号、船名航次和协作人员。
   - `FeeLedgerSearchFilter.tsx` 的业务类型下拉包含 `RE`、`LCL`、`OTHER`，但服务端只允许 `SE/SI/AE/AI/LAND/RAIL`，导致用户选择即报错。
   - `fees/index.tsx` 存在仅弹 toast 的空壳 `onImport` 按钮。
2. **后端 OTel 依赖漏洞导致全量门禁失败**：
   - `server/go.mod` 中 `go.opentelemetry.io/otel` 系列依赖停留在 `v1.45.0`，触发 `govulncheck` 的 `GO-2026-6974` 与 `GO-2026-6975`，导致 `pnpm run check:server:vuln` 和 `pnpm run check:fast` 失败。

## 2. 目标与范围

- **包含**：
  - 将 `server/go.mod` 中 `go.opentelemetry.io/otel*` 升级至 `v1.47.0` 并验证 `pnpm run check:server:vuln` 通过。
  - 在 `ListFeeLedgerRequest` 中补齐 10 个独立可选过滤参数（`order_no`、`house_no`、`fee_name`、`invoice_no`、`consignee`、`shipper`、`sales_name`、`operator_name`、`vessel_name`、`voyage_no`），完善 `biz`/`service`/`data` 独立 AND 查询谓词与后端单测。
  - 修复前端 `fees/index.tsx` 透传、修正 `FeeLedgerSearchFilter.tsx` 业务类型选项为真实已上线品类（`SE/SI/AE/AI`）、移除空壳 `onImport`，更新并补充单测。
- **不包含**：
  - 不新增数据库表结构或迁移，不触碰工作区既有未提交目录 `.trellis/tasks/11-24-finance-workflow-audit/`。

## 3. 验收标准

1. `pnpm run check:server:vuln` 与 `go -C server vet ./...` 退出码为 0。
2. 费用台账同时提交多个独立筛选条件时全部独立透传并按 AND 生效；列表与汇总口径完全一致；`businessType` 仅提供有效选项，空壳导入按钮已移除。
3. 全量门禁 `pnpm run check:fast`（Web + Server 并发门禁）全部通过。
