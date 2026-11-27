# 实施计划与进度（Implement）

## 阶段一：任务初始化
- [x] 创建任务 `11-27-bill-inherit-fee-exchange-rate` 并编写 `prd.md`、`design.md`、`implement.md`
- [x] 注册规范上下文并启动任务

## 阶段二：数据库迁移、Ent 与 Proto 契约
- [x] 新增 `server/migrations/20261127150000_finance_bill_inherit_fee_exchange_rate.sql`
- [x] 更新 Ent Schema（`finance_bill.go`、`finance_bill_line.go`）并执行 `go -C server generate ./...`
- [x] 更新 `server/api/finance/v1/settlement.proto`，执行 `make -C server api && pnpm run generate:web-client`
- [x] 执行 `pnpm run migrate:dev` 应用迁移

## 阶段三：后端领域、数据与传输层改造
- [x] 更新 `biz/finance_bill_types.go`、`biz/finance_bill_fees.go`、`biz/finance_bill.go`、`biz/finance_bill_batch.go`、`biz/finance_netting.go`
- [x] 更新 `data/finance_bill_mapping.go`、`data/finance_bill_write.go`、`data/finance_bill_batch.go`、`data/finance_bill_fees.go`、`data/finance_report_aging.go`
- [x] 更新 `service/settlement_bill.go`

## 阶段四：前端页面与组件对齐
- [x] 更新 `billColumns.tsx`、`BillDetailModal.tsx`、`BillEditModal.tsx`、`BillFeeMaintenance.tsx`、`ledgerExport.ts`、`BillGroupCard.tsx`

## 阶段五：测试、验收脚本与规范更新
- [x] 更新并补充 `server/internal/biz/` 单测、`server/internal/data/` PG 集成测试
- [x] 更新 `scripts/acceptance-finance-foreign-currency.mjs` 与前端单测
- [x] 更新 `.trellis/spec/server/backend/` 相关规范文档
- [x] 运行 `pnpm run check:server`、`pnpm run check:web` 及真实 PG 隔离库集成测试全部通过
