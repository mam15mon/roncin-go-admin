# 实施计划：收付款流水保存即生效与删除

## 前置

- D10 已确认（2026-11-20）：登记即生效只需 `cashflow.create`。
- 审阅确认是否整体删除 `status` 字段（推荐）。
- 对冲子任务已交付 D11 墓碑表。

## 步骤

1. **契约**：改 `settlement.proto`（删 Confirm/Cancel、增 DeleteCashflow、状态字段、能力字段、分摊
   `cashflow_id` optional、错误码）；`make -C server api`；`pnpm run generate:web-client`。
2. **Ent Schema**：改 `finance_cashflow.go`、`finance_verification_allocation.go`、`user.go`（含原流水 ID 快照）；
   `go -C server generate ./...`。
3. **迁移**：核对约束/索引名与存量；写链尾迁移；`pnpm run migrate:dev`。
4. **biz**：Create 直接生效 + 预查与提交前墓碑复查；Delete；删 Confirm/Cancel；补差额去确认；批量权限位；分摊 `CashflowID` 可空。
5. **data**：Delete（锁、有效分摊检查、删除、墓碑、审计）；清理状态条件；读取侧空值处理；用原流水 ID 快照保全普通核销回放及来源指纹。
6. **service**：删除 RPC、能力映射、补差额与批量附带核销权限口径。
7. **sync-dev**：去掉状态设置。
8. **前端**：流水页、导出、核销详情、补差额与建账附带核销的权限门控、幂等错误处理；测试更新。
9. **测试**：
   - 新建即可被核销候选选中；
   - 未核销删除成功；反核销后删除成功，核销单详情分摊仍在、金额不变，相关账单后续核销重放不报错
     （覆盖普通合并账单与费用更正两类场景）；
   - 被占用删除阻断；并发新建有效分摊与删除竞争时删除回滚；版本冲突 409；
   - 删除后原幂等键重试返回已删除（含并发交错）；普通核销旧键回放历史事实、不同载荷拒绝；补差额旧键不重建流水；
   - 仅有 `cashflow.create` 的用户可独立登记、补差额、建账附带新建流水；无 `cashflow.update` 不能删除；
   - 资金报表口径；
   - 前端：删除置灰与原因、保存文案、`canDelete` 省略按 false、已删除错误清键。
10. **规范**：按 design 更新。
11. **验收**：`go -C server test -p 32 ./...`、`go -C server vet ./...`、相关前端定向测试、`pnpm --dir web tsc`、
    `pnpm run check:fast`；REA 实测：新增流水 → 直接核销 → 反核销 → 删除流水 → 核销单仍可查看。

## 提交节点

1. 契约 + Schema + 迁移 + 服务端与测试。
2. 前端与测试。
3. 规范。

## 回滚

迁移前可撤回代码变更。迁移提交后采用前向修复；需恢复旧版时，先恢复迁移前的数据库快照，再切回对应版本。
