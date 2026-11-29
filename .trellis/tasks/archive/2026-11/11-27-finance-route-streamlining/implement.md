# 实施计划与进度（Implement）

## 阶段一：Trellis 任务与上下文准备
- [x] 创建任务目录 `11-27-finance-route-streamlining` 并完成 `prd.md`、`design.md`、`implement.md`
- [x] 执行 `task.py start 11-27-finance-route-streamlining` 激活当前任务

## 阶段二：后端只读查询契约增强与生成
- [x] 更新 `server/api/finance/v1/settlement.proto`（`ListCashflowsRequest`、`ListVerificationsRequest`、`ListNettingsRequest`）
- [x] 更新 `biz` / `data` / `service` 对应过滤字段、谓词与参数校验
- [x] 执行 `make -C server api` 与 `pnpm run generate:web-client`
- [x] 补充后端单元测试 `settlement_filter_test.go` 并通过 `go -C server test -p 32 ./internal/service/... ./internal/biz/...` 与 `go -C server vet ./...`

## 阶段三：抽提共享核销工作台 `features/finance/verification-workbench`
- [x] 迁移 `VerificationWorkbench.tsx`、`verification-allocation.ts`、`verification-candidates.ts` 及原有测试至 `web/src/features/finance/verification-workbench/`
- [x] 实现外层门控 + 会话 `key` 隔离 + `initialContext` 预填与外公司来源校验
- [x] 通过 `index.ts` 公开导出并更新 `.trellis/spec/web/frontend/capability-navigation.md`
- [x] 补充工作台上下文预填与工作区隔离单测

## 阶段四：账单管理动作中心与详情轨迹
- [x] 新增 `web/src/pages/finance/bills/components/billActionGuards.ts` 及单测
- [x] 新增 `web/src/pages/finance/bills/components/BillSettlementHistorySection.tsx` 及单测
- [x] 更新 `BillDetailModal.tsx` 头部「去核销」按钮及详情核销/对冲轨迹区块，补充 `BillDetailModal.test.tsx`
- [x] 更新 `web/src/pages/finance/bills/index.tsx` 批量操作（「登记发票」「去核销」）与详情联动

## 阶段五：收付、核销、对冲串联与高频筛选
- [x] 更新 `web/src/pages/finance/cashflows/index.tsx`（筛选、行内「去核销」、弹窗「保存并去核销」）并补充 `cashflow-verification-flow.test.tsx`
- [x] 更新 `web/src/pages/finance/verifications/index.tsx` 及 `current-workspace.test.tsx`（引用新路径 + 补齐筛选）
- [x] 更新 `web/src/pages/finance/nettings/index.tsx`（补齐 `settlementPartyId` 筛选）

## 阶段六：全量验证与提交
- [x] 运行 `pnpm run check:architecture`、`pnpm --dir web lint`、`pnpm --dir web test` 及 `pnpm run check:fast`
- [x] 确认保留原有未提交文件不被修改或暂存
- [x] 分组提交本次任务变更与生成物

## 归档复核（2026-11-29 UTC）

`34e30ad5`、`abf5cb3b` 已交付只读筛选、账单直达开票与核销、收付带入和详情回退。后续 `89a1dc46`、`8d39ac29`、`ae8f09ba` 补齐差额汇率、公司本位币默认值与流水表单标识。隔离环境已用普通财务会话实测账单和流水带入核销，定向组件测试覆盖核销回退与父级刷新。

- [x] 补齐完整结算轨迹。原先两类记录只显示前 50 条。`8f31f16b` 让核销和对冲独立按服务端总数翻页，切换页大小时从第一页重新查询，回退末页唯一一条核销后刷新并回到仍存在的末页。详情的公司范围、读权限与父级刷新也有回归覆盖。
- 修复提交验收通过。定向 Vitest 2 套 15 例，`pnpm --dir web lint`、`pnpm run check:architecture` 和全量 `pnpm run check:web` 均通过，全量 Vitest 601 套 3,087 例。
- 合并提交 `11d087c1` 上重跑 `BillDetailModal.test.tsx` 和 `BillSettlementHistorySection.test.tsx`，2 套 15 例通过。
- 合并后联合 `pnpm run check:fast` 退出码为 0，前后端门禁均通过。全量 Vitest 601 套 3,087 例通过，1 套 11 例跳过。`git diff --check` 通过。
