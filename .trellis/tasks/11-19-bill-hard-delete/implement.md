# 实施计划：账单物理删除

## 步骤

1. **契约**：改 `settlement.proto`（DeleteBill、去 CANCELLED/取消字段、can_delete、reserved），
   `make -C server api`，`pnpm run generate:web-client`。
2. **Ent Schema**：改 `finance_bill.go`、`user.go`，`go -C server generate ./...`。
3. **迁移**：先在开发库查实际约束名与 `CANCELLED` 账单数量，写链尾迁移；`pnpm run migrate:dev` 应用。
4. **biz/service**：`Delete` 用例、仓储接口、审计事件、`CanDelete`、错误文案；service 适配。
5. **data**：`financeBillRepo.Delete`（单事务、锁序、依外键顺序删除并核对行数）；去掉 9 处
   `StatusNEQ(CANCELLED)` 与原生 SQL 条件；改名 `billDeletionDependencies`。
6. **前端**：账单列表/详情删除交互、状态映射、对冲/发票展示分支、`canDelete`。
7. **测试**：
   - 改写现有取消相关单测/集成测试为删除语义；
   - 新增集成测试：曾红冲发票 + 反核销 + 已取消对冲的账单删除后，关联行全部清除，发票/核销/
     对冲/流水仍可读且金额不变；有效依赖存在时拒绝；版本冲突 409；释放费用可重新建账；
   - 前端：删除确认、成功刷新、`canDelete` 省略按 false。
8. **规范**：更新 `finance-bill-currency.md`、`finance-ledger-snapshots.md`、`glossary.md`、
   `error-catalog.md`、`order-fee-correction.md`、`database-guidelines.md` 中的取消账单描述。
9. **验收**：`go -C server test -p 32 ./...`、`go -C server vet ./...`、相关前端定向测试、
   `pnpm --dir web tsc`、`pnpm run check:fast`；REA 浏览器实测删除一张曾反核销的账单。

## 提交节点

- 提交 1：契约 + Schema + 迁移 + 服务端实现与测试（生成物同提交）。
- 提交 2：前端交互与测试。
- 提交 3：规范更新。

## 回滚

迁移会物理删除数据，无法回滚数据；代码回滚以提交为单位 `git revert`，开发库如需恢复由用户决定是否重建。
