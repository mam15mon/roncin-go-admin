# 实施计划：收付款流水保存即生效与删除

## 前置

- `11-20-commission-monthly-cumulative` 已完成。
- D10 已确认：登记即生效只需 `cashflow.create`。

## 步骤

1. **契约**：改 `settlement.proto`（删 Confirm/Cancel、增 DeleteCashflow、删状态字段与确认/取消字段、能力字段）；
   `make -C server api`；`pnpm run generate:web-client`。
2. **Ent Schema**：改 `finance_cashflow.go`、`user.go`；`go -C server generate ./...`。
3. **迁移**：核对约束/索引名与存量；写链尾迁移；`pnpm run migrate:dev`。
4. **biz**：Create 直接生效；Delete；删 Confirm/Cancel；补差额去确认；批量权限位。
5. **data**：Delete（锁、引用检查、删除、审计）；能力投影；清理状态条件。
6. **service**：删除 RPC、能力映射、补差额与批量附带核销权限口径。
7. **sync-dev**：去掉状态设置。
8. **前端**：流水页、导出、补差额与建账附带核销的权限门控；测试更新。
9. **测试**：
   - 新建即出现在核销候选；
   - 未被引用删除成功、被引用删除阻断并返回核销单号、删除核销后可删；版本冲突 409；删除写审计；
   - 删除与核销创建并发：二者互斥，不出现无主分摊；
   - 仅有 `cashflow.create` 的用户可独立登记、补差额、建账附带新建流水；无 `cashflow.update` 不能删除；
   - 资金报表口径；
   - 前端：删除置灰与原因、保存文案、`canDelete` 省略按 false。
10. **规范**：按 design 更新。
11. **验收**：`go -C server test -p 32 ./...`、`go -C server vet ./...`、相关前端定向测试、`pnpm --dir web tsc`、
    `pnpm run check:fast`；REA 实测：新增流水 → 直接核销 → 删除核销 → 删除流水。

## 提交节点

1. 契约 + Schema + 迁移 + 服务端与测试。
2. 前端与测试。
3. 规范。

## 回滚

迁移删除列，不可回滚；代码按提交 `git revert`。
