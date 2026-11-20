# 实施计划：收付款流水保存即生效与删除

## 前置

- 审阅确认是否整体删除 `status` 字段（推荐）或保留单值枚举。
- 迁移若发现 DRAFT/CANCELLED 存量，删除前取得用户授权（当前开发库为 0）。

## 步骤

1. **契约**：改 `settlement.proto`；`make -C server api`；`pnpm run generate:web-client`。
2. **Ent Schema**：改 `finance_cashflow.go`、`user.go`；`go -C server generate ./...`。
3. **迁移**：核对约束/索引名；写链尾迁移；`pnpm run migrate:dev`。
4. **biz**：Create 直接生效、Delete 用例、删 Confirm/Cancel、补差额去确认。
5. **data**：`Delete` 实现；清理状态条件（流水仓储、核销候选与分配校验、资金报表原生 SQL、汇总）。
6. **service**：映射 `can_delete` / `delete_blocked_reason`、删除 RPC。
7. **sync-dev**：去掉状态设置。
8. **前端**：流水页、导出、核销补差额文案；测试更新。
9. **测试**：
   - 新建即可被核销候选选中；
   - 未核销删除成功、反核销后删除成功且核销单可读、被占用删除阻断、版本冲突 409；
   - 补差额核销一次提交，流水直接生效；
   - 资金报表口径（去掉 DRAFT/CANCELLED 夹具后结果一致）；
   - 前端：删除置灰与原因、保存成功文案、`canDelete` 省略按 false。
10. **规范**：按 design 更新。
11. **验收**：`go -C server test -p 32 ./...`、`go -C server vet ./...`、相关前端定向测试、
    `pnpm --dir web tsc`、`pnpm run check:fast`；REA 实测：新增流水 → 直接核销 → 反核销 → 删除流水。

## 提交节点

1. 契约 + Schema + 迁移 + 服务端与测试。
2. 前端与测试。
3. 规范。

## 回滚

迁移删除列与可能的存量数据，不可回滚数据；代码按提交 `git revert`。
