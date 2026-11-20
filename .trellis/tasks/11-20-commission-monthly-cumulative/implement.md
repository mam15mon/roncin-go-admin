# 实施计划：提成月度累计结算

## 前置

- 用户授权迁移删除开发库旧提成数据（2 份申请、2 条提成明细及相关表），之后重跑 `pnpm run sync:dev`。
- 本任务先于对冲、流水、核销三个子任务实施。

## 步骤

1. **纯计算**：`biz/finance_commission_accrual.go`（切片分组、累计应得、本次金额、合计校验）及单测
   （跨方案日期、亏损、负差额、零额、舍入）。
2. **契约**：改 `settlement.proto` 与 `workbench.proto`（删旧 RPC、改申请与预估、增奖惩）；
   `make -C server api`；`pnpm run generate:web-client`；权限变化时 `pnpm run generate:permission-keys`。
3. **Ent Schema**：删提成单/明细/调整，重建申请明细，增奖惩表，申请头加 `PAID`；`go -C server generate ./...`。
4. **迁移**：删除旧表与旧申请数据（已授权后），建新表与约束；`pnpm run migrate:dev`。
5. **data / biz**：提交、重新提交、删除、批准、驳回、标记发放、奖惩、预估；已申请聚合查询。
6. **拆除**：按 design「拆除清单」删除业务写入路径中的提成重算与阻断，订单拆分等检查改查申请订单行；
   `go -C server build ./...` 与 `go -C server vet ./...` 通过后再处理测试。
7. **测试改写**：删除旧机制专属测试；改写受影响的账单、核销、对冲、更正、补录、订单拆分集成测试（去掉提成断言）；
   新增月度累计集成测试（真实 PostgreSQL）：
   - 回款 → 预估 → 次月提交 → 批准 → 发放；
   - 批准后追加成本 / 部分反核销 → 下次申请负行抵扣；
   - 方案在两次回款之间变更；
   - 待审批未处理时提交下月不重复；驳回后删除、重新提交重算；
   - 奖惩纳入、删除、申请删除后释放；整单为负拒绝；
   - 订单出现在申请明细后拆分被拦截。
8. **sync-dev**：按新结构注入方案、回款、申请（待审批、已批准、已发放各一）与奖惩。
9. **前端**：提成页、工作台、路由；删除旧组件；测试更新。
10. **规范**：按 design 改写 `finance-commission-lock.md`、ADR 0014 增补、术语表等。
11. **验收**：`go -C server test -p 32 ./...`、`go -C server vet ./...`、相关前端定向测试、`pnpm --dir web tsc`、
    `pnpm run check:architecture`、`pnpm run check:fast`；REA 实测员工提交、财务批准与发放、预估展示。

## 提交节点

1. 纯计算 + 单测。
2. 契约 + Schema + 迁移 + 新服务端实现与测试。
3. 拆除旧机制及测试改写。
4. 前端。
5. 规范。

## 回滚

迁移删除旧数据不可回滚；代码按提交 `git revert`。上线前无生产数据。
