# 开发演示种子与种子体系

本仓库的初始化数据按职责分为四层：

1. `server/migrations/`：正式 SQL 迁移及随 Schema 交付的必要种子，按版本有序执行。
2. `server/cmd/migrate/`：迁移完成后的同步钩子，负责权限目录等需要与当前代码同步的数据。
3. `server/cmd/bootstrap-admin/`：初始化管理员与默认分公司，供新环境建立管理入口。
4. `pnpm run sync:all` 同步船公司、港口、航司、机场、行政区划和船代等行业主数据；`sync-dev` 则创建开发演示所需的组织、订单、财务等业务数据。两者不能代替正式迁移。

计费单位目录存在双源约束：`server/migrations/20261020100000_billing_unit_catalog.sql` 与 `server/internal/data/billing_unit_seed.go` 必须保持一致，由 `server/internal/data/billing_unit_catalog_integration_test.go` 验证。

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

在仓库根目录执行 `pnpm run sync:dev`，向已配置的开发数据库幂等同步演示数据；行业主数据可通过 `pnpm run sync:all` 同步。
