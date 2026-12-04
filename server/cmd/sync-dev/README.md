# 开发演示种子与种子体系

本仓库的初始化数据按职责分为四层：

1. `server/migrations/`：正式 SQL 迁移及随 Schema 交付的必要种子，按版本有序执行。
2. `roncin-ctl` 的 `init`、`release`、`migrate`：执行正式迁移，并在迁移后同步权限目录等需要与当前代码一致的数据。
3. `roncin-ctl init` 引导初始管理员，传 `-with-branches` 时一并补齐默认分公司。开发库也可单独运行 `pnpm run bootstrap:admin` 初始化管理员和默认分公司。
4. 六类行业主数据随 `pnpm run ctl:init` 初始化，日常用 `pnpm run ctl:release` 同步。完成管理员初始化后，执行 `pnpm run sync:dev` 幂等写入组织、订单、财务等演示数据。

正式迁移与开发种子的默认计费单位目录必须一致，由集成测试验证。 [种子基线](../../migrations/20261203000001_seed_baseline.sql) · [开发种子](../../internal/data/billing_unit_seed.go) · [集成测试](../../internal/data/billing_unit_catalog_integration_test.go)

## 文件职责

- `main.go`：命令入口、上下文、执行编排、结果摘要和通用辅助函数。
- `org_staff.go`：组织与员工。
- `master_data.go`：参考数据与财务主数据。
- `partners.go`：客商及其关联资料。
- `sea_orders.go`：海运订单及费用。
- `finance.go`：财务账单与资金流水。
- `lock_governance.go`：订单锁治理及相关单证版本。
- `commission.go`：提成规则与台账。
- `sea_documents.go`：海运单证操作与分单版本。
- `operations.go`：订单操作数据。
- `air_export.go`：空运出口订单及主单历史。
- `main_integration_test.go`：开发演示种子的 PostgreSQL 集成验证。

在仓库根目录执行 `pnpm run sync:dev`，向已配置的开发数据库幂等同步演示数据。日常更新行业主数据使用 `pnpm run ctl:release`。
