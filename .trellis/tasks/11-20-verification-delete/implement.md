# 实施计划：核销反核销改为删除

## 前置

- `11-20-commission-monthly-cumulative` 已完成。
- 与 `11-20-netting-no-draft` 约定由先实施者建立「同账单结算后进先出」共用判定。

## 步骤

1. **契约**：改 `settlement.proto`（Reverse → Delete，删状态与反核销字段、分摊 active，能力字段）；
   `make -C server api`；`pnpm run generate:web-client`。
2. **权限**：reverse 改名 delete；`pnpm run generate:permission-keys`。
3. **Ent Schema**：改 `finance_verification.go`、`finance_verification_allocation.go`、`user.go`；`go -C server generate ./...`。
4. **迁移**：核对约束/索引名与存量；写链尾迁移；`pnpm run migrate:dev`。
5. **biz / data**：`Delete`；后进先出判定（若尚未建立）；能力投影；清理状态与 active 过滤。
6. **service**：删除 RPC、能力映射。
7. **前端**：核销页、导出、相关提示文案；测试更新。
8. **测试**：
   - 改写反核销相关集成测试为删除语义；
   - 最晚核销删除后账单、流水已核销金额恢复；有更晚核销或对冲时阻断并返回单号；先删更晚再删本单成功；
   - 普通合并账单尾差与费用更正场景：删除最晚核销后剩余结算归属不变、后续核销不报错；
   - 删除后更正覆盖不成立时回滚；补差额核销删除后差额流水仍在；版本冲突 409；删除写审计；
   - 前端：删除置灰与原因、确认交互、`canDelete` 省略按 false。
9. **规范**：按 design 更新。
10. **验收**：`go -C server test -p 32 ./...`、`go -C server vet ./...`、相关前端定向测试、`pnpm --dir web tsc`、
    `pnpm run check:fast`；REA 实测：建账 → 核销两次 → 先删第一次被拦 → 删第二次 → 再删第一次。

## 提交节点

1. 契约 + 权限 + Schema + 迁移 + 服务端与测试。
2. 前端与测试。
3. 规范。

## 回滚

迁移删除列，不可回滚；代码按提交 `git revert`。
