# 实施计划：对冲提交即生效与删除

## 前置

- 用户授权迁移删除开发库 DRAFT 对冲（当前 1 张）。
- 审阅确认 D2、D3 与 `confirmed_at` 是否改名。

## 步骤

1. **契约**：改 `settlement.proto`（删 Confirm/Cancel/Preview/Create，增 DeleteNetting，枚举与字段
   reserved，能力字段）；`make -C server api`；`pnpm run generate:web-client`。
2. **权限**：`internal/access/manifest.go` 删 `FinanceNettingConfirm`；
   `pnpm run generate:permission-keys`（迁移后权限同步自动删除退役权限码，验收时确认库内已无该码）。
3. **Ent Schema**：改 `finance_netting.go`、`user.go`；`go -C server generate ./...`。
4. **迁移**：开发库查约束名与 DRAFT/CANCELLED 数量及其提成引用；写链尾迁移；`pnpm run migrate:dev`。
5. **biz**：删草稿/取消常量与用例，批量规划直接生效，`Delete` 用例，能力判定函数。
6. **data**：批量建账生效逻辑（锁账单、校验、激活、覆盖校验、提成重算）；`Delete` 实现；能力投影；
   清理各处 DRAFT/CANCELLED 过滤；提成重算「无触发源」模式。
7. **service**：映射能力字段、删除 RPC、去掉旧 RPC。
8. **sync-dev**：注入数据改为已生效对冲。
9. **前端**：对冲管理页、建账工作台提示、账单依赖文案、导出；更新/新增测试。
10. **测试**：
    - 改写 `finance_netting_transaction_integration_test.go`、`finance_commission_netting_integration_test.go`
      中 Confirm/Cancel 用例为「建账即生效 / 删除」；
    - 新增：建账即生效后余额扣减、提成经济重算已执行；提交中途失败整体回滚；
      无引用删除后余额恢复且账单可删除；有引用删除被阻断且反冲可用；版本冲突 409；
      删除不产生引用已删对冲的调整；
    - 前端：操作列置灰与原因、删除确认、`canDelete` 省略按 false。
11. **规范**：按 design「规范同步」更新。
12. **验收**：`go -C server test -p 32 ./...`、`go -C server vet ./...`、相关前端定向测试、
    `pnpm --dir web tsc`、`pnpm run check:fast`；REA 浏览器实测：对冲建账 → 对冲管理直接已生效 →
    删除 → 账单余额恢复。

## 提交节点

1. 契约 + 权限 + Schema + 迁移 + 服务端实现与测试（生成物同提交）。
2. 前端与测试。
3. 规范。

## 回滚

迁移物理删除数据，数据不可回滚；代码以提交为单位 `git revert`。
