# 实施计划

按三个可独立验证的组推进，每组代码、生成物和迁移一起提交。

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
   账单删除阻断提示和隔离库的迁移断言测试。
5. 提交 `refactor: 删除发票草稿状态`。

## 组 C：账单状态与确认字段（R1、R4）

1. 改 proto、Ent schema（含 user 反向边与索引），重新生成。
2. 按 design 列表删除所有状态判断，`ConfirmedBy` → `CreatedBy`；
   `go -C server build ./...` 收敛编译错误。
3. 前端删除 `FinanceBillStatus` 引用与残留「草稿」文案（R4），保留业务五态筛选。
   同步更新 `sync-dev`、财务 API 验收脚本与 Playwright，用可读取、可开票、可核销验证建账生效。
4. 验证：
   - `go -C server test -p 32 ./...`
   - `pnpm --dir web test:changed`、`pnpm --dir web tsc`
5. 提交 `refactor: 删除账单草稿与确认状态`。

## 组 D：迁移与收尾（R5、R6）

1. 在临时库验收完整迁移和异常数据回滚，再重建演示数据。
2. 验证新库后切换至原本地开发库名称，并恢复开发服务。
3. 更新 `.trellis/spec` 相关条目（glossary、error-catalog、finance-invoice-registration、
   order-fee-review、finance-ledger-snapshots、workbench-todos 等以 grep 为准）。
4. 全量门禁 `pnpm run check:fast`。
5. 用 REA 浏览器检查重建后的账单列表、详情及信用额度设置。Playwright 验证人民币建账、登记和核销；真实 PostgreSQL 与前端测试验证作废、红冲及改登记。

## 回滚点

每组一个提交，可按组 `git revert`；迁移只删列不删行，开发库回滚需重建列
（开发期可接受，生产尚未上线）。

## 验收结果

- 正式迁移在隔离 PostgreSQL 中验证空库、存量有效记录升级和异常记录原子拒绝。
- 本地开发库已换成新建的库，载入三条迁移及演示数据。演示账单均记录建账人，行政区划保留 3,095 条公共参考数据，旧开发库已删除。
- `pnpm run check:fast`、真实 PostgreSQL 财务与迁移回归、人民币应收应付 HTTP 与 Playwright、外币连续链路及 REA 本地浏览器检查均通过。
