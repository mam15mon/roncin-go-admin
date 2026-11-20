# 实施计划

## 组 A：无用接口（R5）——与账务链无关，先做

1. 删 proto RPC 与消息，`make -C server api`，`pnpm run generate:web-client`。
2. 删 handler、用例、仓储方法；逐个 grep 确认无内部调用方。
3. 调整只为这些方法存在的测试。
4. 验证：`go -C server build ./...`、`go -C server test -p 32 ./internal/...`、`pnpm --dir web tsc`。
5. 提交 `refactor: 删除前端未调用的财务接口`。

## 组 B：旧更正账务（R1–R4、R6）

1. proto 字段 reserved，Ent schema 删字段与边，`go -C server generate ./...`。
2. 按 design §2–§5 删除 biz / data / service 代码，编译收敛。
3. 写迁移（含断言），`pnpm run migrate:dev`。
4. 前端删账单用途列、详情、导出。
5. 补验证：
   - 替代费用与普通费用同单建账、批量对冲、核销（真实 PostgreSQL 集成测试）；
   - 替代费用回款计入月度提成；
   - 待审改单原费用不可建账、原费用有账单时改单被拒（既有测试保持通过）。
6. 验证：`go -C server test -p 32 ./...`、`pnpm --dir web test:changed`、`pnpm --dir web tsc`。
7. 提交 `refactor: 退役旧更正账务链`。

## 组 C：规范与验收（R7）

1. 更新 `order-fee-correction.md`、glossary、error-catalog、capability-navigation。
2. `pnpm run check:fast`。
3. REA 浏览器实测：改单批准 → 替代费用与普通费用一起建账 → 核销 → 提成预估。
4. 提交 `docs: 同步更正账务退役规范`。

## 回滚点

组 A、组 B 各一个提交，可分别 `git revert`；迁移只删空列。
