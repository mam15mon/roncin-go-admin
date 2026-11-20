# 实施计划

按三个可独立验证的组推进，每组完成后单独提交。

## 组 A：已建账费用修改开关（R3）——最独立，先做

1. 改 proto，`make -C server api`，`pnpm run generate:web-client`。
2. 删 biz / data / service 对应代码与 Ent 字段，`go -C server generate ./...`。
3. 改 `manifest.go` 说明，`pnpm run generate:permission-keys`。
4. 删前端面板与测试用例。
5. 验证：
   - `go -C server test -p 32 ./internal/biz/... ./internal/data/... ./internal/service/...`
   - `pnpm --dir web exec vitest run src/pages/finance/fee-settings/components/CustomSettingsPanel.test.tsx`
   - `pnpm --dir web tsc`
6. 提交 `refactor: 删除未生效的已建账费用修改策略`。

## 组 B：发票草稿状态（R2）

1. 改 proto 与 Ent 枚举，重新生成。
2. 有效发票判断改为仅 `ISSUED`（含原生 SQL）。
3. 前端删除草稿标签、取消草稿分支与 `?? DRAFT` 兜底。
4. 验证：发票相关 Go 测试、`src/pages/finance/invoices/**` 定向 vitest、
   账单删除阻断提示测试。
5. 提交 `refactor: 删除发票草稿状态`。

## 组 C：账单状态与确认字段（R1、R4）

1. 改 proto、Ent schema（含 user 反向边与索引），重新生成。
2. 按 design 列表删除所有状态判断，`ConfirmedBy` → `CreatedBy`；
   `go -C server build ./...` 收敛编译错误。
3. 前端删除 `FinanceBillStatus` 引用与残留「草稿」文案（R4）。
4. 验证：
   - `go -C server test -p 32 ./...`
   - `pnpm --dir web test:changed`、`pnpm --dir web tsc`
5. 提交 `refactor: 删除账单草稿与确认状态`。

## 组 D：迁移与收尾（R5、R6）

1. 编写迁移（三组的列变化合并为一个文件，或每组各一个文件——以每组提交都可
   独立迁移为准，推荐每组一个文件随组提交）。
2. `pnpm run migrate:dev` 在开发库执行，确认断言通过、Schema 与 Ent 一致。
3. 更新 `.trellis/spec` 相关条目（glossary、error-catalog、finance-invoice-registration、
   order-fee-review、finance-ledger-snapshots、workbench-todos 等以 grep 为准）。
4. 全量门禁 `pnpm run check:fast`。
5. 用 REA 浏览器实测：账单列表/详情、开票登记与作废、费用设置页。

## 回滚点

每组一个提交，可按组 `git revert`；迁移只删列不删行，开发库回滚需重建列
（开发期可接受，生产尚未上线）。
