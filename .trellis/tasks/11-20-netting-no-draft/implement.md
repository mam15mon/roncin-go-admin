# 实施计划：对冲提交即生效与删除

## 前置

- D9 已授权（2026-11-20）：迁移删除 NT26090001。执行前重新核对目标仅此一张且无提成/调整引用，
  不一致则停止并重新确认；迁移后修正 `sync-dev` 并重跑 `pnpm run sync:dev` 重建为已生效对冲。
- 确认 D11 墓碑表由本子任务还是收付款子任务先建。

## 步骤

1. **契约**：改 `settlement.proto`（删 Confirm/Cancel，增 DeleteNetting，枚举与字段 reserved，能力字段，
   批量预览每账单抵扣额与剩余余额）；`make -C server api`；`pnpm run generate:web-client`。
2. **权限**：`manifest.go` 删 `FinanceNettingConfirm`；`pnpm run generate:permission-keys`。
3. **Ent Schema**：改 `finance_netting.go`、`user.go`（及墓碑表）；`go -C server generate ./...`。
4. **迁移**：核对约束名与目标记录；写链尾迁移（含断言）；`pnpm run migrate:dev`。
5. **biz**：删草稿/取消；Create 与批量规划直接生效；`Delete`；能力判定；
   `FinanceNettingDeletePreservesHistory`。
6. **data**：生效内核（锁账单、校验、激活、覆盖校验、完整重放、经济重算）；批量建账中对冲先于核销；
   预览输出抵扣额；`Delete`（引用检查、重放比较、墓碑、重算）；触发种类归属分支调整；能力投影；
   清理 DRAFT/CANCELLED 过滤。
7. **service**：NETTING 批量建账服务端校验对冲创建权；映射能力字段；删除 RPC。
8. **sync-dev**：注入数据改为已生效对冲。
9. **前端**：对冲管理页；建账工作台逐张余额展示与校验；账单依赖文案；导出；测试更新。
10. **测试**：
    - 改写 `finance_netting_transaction_integration_test.go`、`finance_commission_netting_integration_test.go`、
      `finance_netting_preview_integration_test.go`、`finance_correction_integration_test.go` 中 Confirm/Cancel 用例；
    - 新增：批量建账即生效与余额扣减；同批核销按抵扣后余额（20 可、30 拒）；无对冲权被拒；
      订单已有提成 + 需经济调整时创建成功（原 NETTING_CONFIRM 缺陷）；无计提订单的结算重放失败仍拦截；
      提交中途失败整体回滚；删除成功后余额恢复、账单可删除；有引用阻断；后续核销依赖抵扣顺序时阻断
      （构造普通合并账单尾差场景与费用更正场景）；删除后原幂等键重试返回已删除；版本冲突 409；
    - 前端：工作台余额校验、操作列置灰与原因、删除确认、`canDelete` 省略按 false。
11. **规范**：按 design「规范同步」更新。
12. **验收**：`go -C server test -p 32 ./...`、`go -C server vet ./...`、相关前端定向测试、`pnpm --dir web tsc`、
    `pnpm run check:fast`；REA 浏览器实测：对冲建账（附带核销）→ 对冲管理直接已生效 → 删除 → 账单余额恢复。

## 提交节点

1. 契约 + 权限 + Schema + 迁移 + 服务端实现与测试（生成物同提交）。
2. 前端与测试。
3. 规范。

## 回滚

迁移物理删除数据，数据不可回滚；代码以提交为单位 `git revert`。
