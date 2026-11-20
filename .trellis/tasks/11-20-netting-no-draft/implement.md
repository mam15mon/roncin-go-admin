# 实施计划：对冲提交即生效与删除

## 前置

- `11-20-commission-monthly-cumulative` 已完成。
- D9 已授权删除 `NT26090001`；已反冲对冲的删除也已授权（2026-11-20）。执行前均重新核对目标。
- 与 `11-20-verification-delete` 约定由先实施者建立「同账单结算后进先出」共用判定。

## 步骤

1. **契约**：改 `settlement.proto`（删 Confirm/Cancel/Reverse，增 DeleteNetting，删状态与撤销字段、分摊 active，
   能力字段，批量预览抵扣额）；`make -C server api`；`pnpm run generate:web-client`。
2. **权限**：删 `FinanceNettingConfirm`，reverse 改名 delete；`pnpm run generate:permission-keys`。
3. **Ent Schema**：改 `finance_netting.go`、`finance_netting_allocation.go`、`user.go`；`go -C server generate ./...`。
4. **迁移**：核对约束名与目标记录；写链尾迁移（锁表、精确复核、删除、删列、权限授予迁移）；先隔离库验证，再 `pnpm run migrate:dev`。
5. **biz**：删状态与撤销用例；Create 与批量规划直接生效；`Delete`；后进先出判定（若尚未建立）。
6. **data**：生效内核；批量建账中对冲先于核销、按 groupKey 共用分配；`Delete`；能力投影；清理状态与 active 过滤。
7. **service**：NETTING 批量建账服务端校验对冲创建权；能力映射；删除 RPC。
8. **sync-dev**：注入已生效对冲（新单号、新键），重跑 `pnpm run sync:dev`。
9. **前端**：对冲管理页；建账工作台逐组余额展示与校验；账单依赖文案；导出；测试更新。
10. **测试**：
    - 改写 `finance_netting_transaction_integration_test.go`、`finance_netting_preview_integration_test.go`、
      `finance_correction_integration_test.go`（123 行起改为两次直接生效，撤销按倒序）中的确认/取消/反冲用例；
    - 新增：批量建账即生效与余额扣减；同批核销按抵扣后余额（20 可、30 拒）；无对冲权被拒；提交中途失败整体回滚；
      最晚结算可删、余额恢复、账单可删；有更晚核销或对冲时阻断并返回单号；删除后更正覆盖不成立时回滚；
      版本冲突 409；同方向多张账单逐张比对预览与入库余额；
    - 迁移：空库、精确种子、目标漂移（额外记录、分摊变化）三种情形；
    - 前端：工作台余额校验、操作列置灰与原因、删除确认、`canDelete` 省略按 false。
11. **规范**：按 design 更新。
12. **验收**：`go -C server test -p 32 ./...`、`go -C server vet ./...`、相关前端定向测试、`pnpm --dir web tsc`、
    `pnpm run check:fast`；REA 实测：对冲建账（附带核销）→ 对冲管理直接可见 → 先删核销再删对冲 → 账单余额恢复。

## 提交节点

1. 契约 + 权限 + Schema + 迁移 + 服务端实现与测试（生成物同提交）。
2. 前端与测试。
3. 规范。

## 回滚

迁移物理删除数据，不可回滚；代码按提交 `git revert`。
