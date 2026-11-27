# 实施计划与进度（Implement）

## 阶段一：任务与漏洞门禁修复
- [x] 创建并配置任务 `11-27-fee-ledger-filters-and-otel-vuln`
- [x] 升级 `server/go.mod` 中的 `go.opentelemetry.io/otel*` 至 `v1.47.0` 并通过 `pnpm run check:server:vuln`

## 阶段二：后端费用台账独立筛选
- [x] 更新 `server/api/finance/v1/settlement.proto` 新增 10 个可选过滤参数
- [x] 更新 `server/internal/biz/settlement.go`、`server/internal/service/settlement_fee_ledger.go`、`server/internal/data/settlement.go`
- [x] 执行 `make -C server api` 与 `pnpm run generate:web-client`
- [x] 补充服务端 `ListFeeLedger` 过滤单测

## 阶段三：前端费用台账筛选与测试修复
- [x] 修复 `web/src/pages/finance/fees/index.tsx` 参数透传并移除空壳 `onImport`
- [x] 修正 `web/src/pages/finance/fees/components/FeeLedgerSearchFilter.tsx` 业务类型与提示文案
- [x] 更新 `fee-query-state.test.tsx`、`filter-settings.test.tsx`、`FeeLedgerSearchFilter.test.tsx`

## 阶段四：全量验证与分组提交
- [x] 运行 `pnpm run check:fast` 确认 Web + Server 全部通过
- [x] 提交变更并保留工作区既有未跟踪文件 `.trellis/tasks/11-24-finance-workflow-audit/`
