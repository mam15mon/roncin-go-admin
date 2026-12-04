# Roncin Go Admin 服务端

基于 [go-kratos/kratos](https://github.com/go-kratos/kratos) v3 的货代后台服务：
Protobuf 契约优先（HTTP + gRPC 双传输）、Ent + PostgreSQL 持久化、Wire 依赖注入。
目录约定、分层边界与权限清单规则见[根协作规范](../AGENTS.md)与[服务端协作规范](AGENTS.md)。
Go 工具链版本以 [go.mod](go.mod) 为准。行业资料来源和同步参数见[种子说明](seeds/README.md)。

## 目录结构

```text
api/                  Protobuf 契约与生成的绑定代码（唯一契约真相源）
cmd/                  入口指令
  server/               主服务入口
  roncin-ctl/           初始化、发版、体检及按需迁移、管理员引导、行业资料同步
  export-permission-manifest/   导出权限码清单供前端权限键生成
  generate-access-rules/        由 Proto 契约生成接口权限规则
configs/              运行配置（config.yaml、config.production.yaml 等，不含凭据）
internal/
  biz/                  领域对象、用例、仓储接口与业务规则
  data/                 Ent 仓储实现与持久化转换
  service/              传输层 DTO 转换与用例调用
  server/               HTTP/gRPC 注册、中间件与静态资源服务
  access/               权限 Manifest 与权限码
  conf/                 配置 Protobuf（make config 生成）
  platform/             日志、遥测等平台能力
  webassets/            生产前端静态资源内嵌
migrations/           版本化 SQL 迁移脚本（用法见 migrations/README.md）
seeds/                六类行业主数据归档与内嵌快照（来源见 seeds/README.md）
openapi.yaml          生成的 OpenAPI 文档
```

## 代码生成

```bash
make init      # 安装 wire、buf 等生成器
make api       # 生成 API 绑定、服务端 OpenAPI 与接口权限规则
make config    # 生成配置 Protobuf
make all       # 全量生成、Wire 与模块整理
```

修改 `.proto`、权限 Manifest 或 Ent Schema 后必须重新生成对应代码，不手工修改
生成物。前端 OpenAPI 客户端在仓库根目录执行 `pnpm run generate:web-client` 更新。
从仓库根目录运行 `pnpm run generate:contracts` 可生成全部契约产物，
`pnpm run check:contracts` 可在临时目录重建并比较当前工作区。Buf 版本由
`make -s -C server buf-version` 给出，插件版本固定在 `buf.gen*.yaml`。

## 本地运行

在仓库根目录准备 `.env.local`，启动 PostgreSQL 并创建开发库，然后按场景执行：

- `pnpm run ctl:init` 首次初始化，应用迁移、引导初始管理员并同步行业主数据。首次创建管理员时设置 `BOOTSTRAP_ADMIN_*`，需要补建北京（BJ）、成都（CD）分公司时加 `-with-branches`。
- `pnpm run ctl:release` 日常升级，严格校验并应用迁移，同步行业主数据。
- `pnpm run ctl:status` 只读检查迁移、管理入口、组织和行业主数据状态。

初始化后用 `pnpm dev` 启动前后端，或用 `pnpm run dev:server` 单独启动后端并启用 Air 热重载。也可在 `server/` 目录直接运行：

```bash
go run ./cmd/server -conf ./configs
```

`configs/config.yaml` 默认监听 HTTP `0.0.0.0:8000` 和 gRPC `0.0.0.0:9000`。

按需单独操作时，`pnpm run migrate:dev` 用于允许重录校验和的开发迁移，`pnpm run migrate:server` 用于严格迁移，`pnpm run bootstrap:admin` 用于引导管理员或补齐授权。需要注入开发演示数据时，先完成管理员初始化，再执行 `pnpm run sync:dev`。环境变量、引导选项和运维步骤见 [roncin-ctl 使用手册](../docs/roncin-ctl-guide.md)。

## 测试与检查

```bash
go test -p 32 ./...
go vet ./...
```

仓库根目录的 `pnpm run check:server` 会额外执行 Proto lint 和
govulncheck。扫描由 `scripts/check-server-vuln.mjs` 统一执行；脚本仅对精确
匹配 `github.com/xuri/excelize/v2@v2.11.1-0.20260728235842-f98df08a8f6a`
的 `GO-2026-6452` 做审计豁免，因为该伪版本已包含上游完整修复提交
`f98df08a8f6aed8bc3b193115d1abb5b1ea2e433`，且有内存与临时文件路径的
恶意工作簿回归测试。
上述豁免只在扫描报告受影响且模块、版本和漏洞编号精确匹配时适用，不随依赖升级扩大。
其他可达漏洞或扫描异常仍会使检查失败；当前依赖版本以 `go.mod` 为准。

## 构建与部署

在仓库根目录执行 `pnpm run build`，先构建前端并暂存静态资源，再调用
`make -C server build`。生产交付只有同一构建的两个静态二进制
`server/bin/roncin-server` 和 `server/bin/roncin-ctl`。前端资源、SQL 迁移和六类行业快照均已内嵌，
发布包无需资源目录。`pnpm run build:server` 需要先暂存前端资源，运维工具可用
`pnpm run build:ctl` 单独构建。

向运维进程注入目标库的 `DATABASE_SOURCE`。首次准备好创建管理员所需的环境变量后执行
`./roncin-ctl init`，需要补齐 BJ/CD 时加 `-with-branches`。日常升级执行
`./roncin-ctl release`，严格迁移并同步有变化的行业资料。执行
`./roncin-ctl status` 可只读核对迁移、管理入口、组织和行业资料状态。随后由 systemd 启动
`roncin-server`，并通过 HTTPS 反代同域提供 `/api/*`、健康检查和前端页面。

更新迁移或行业资料时，在源码修改正式 SQL 迁移或[归档文件](seeds/README.md)，重新构建并交付，
再执行 `./roncin-ctl release`。行业资料可用 `./roncin-ctl seed sync` 离线预览。
备份、运行依赖和回滚步骤见[生产构建与独立部署](../README.md#-生产构建与独立部署)。
