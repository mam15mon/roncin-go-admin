# Roncin 国际货代协同管理平台

Roncin 面向国际货代团队，覆盖海运和空运进出口、单证协作、费用、账单、结算与提成。开发时前后端分别热重载，生产由 Go 服务同域提供后台页面、`/api/*` 和 `/health/*`。

## 核心业务特性

- **海运与空运订单**覆盖四个品类。海运支持主单、分单及运输执行，出口支持集装箱、放货凭证、拆票和改配。空运支持共享主运单、分运单和计费重确认。海运和空运进口均支持按票服务。
- **费用与财务**支持多币种费用和汇率折算、订单资料与费用审核、应收应付批量建账、发票登记、收付款核销、对冲、报表和月度提成。
- **多组织工作区**通过顶栏切换。系统工作台管理公共资料和授权，公司工作台限定经营数据范围。进入公司须有有效成员资格，操作按后端统一权限清单授权。支持本地账密、钉钉登录及通行密钥。
- **主数据**包括币种、箱型、税目和可离线同步的六类行业目录。见[行业主数据说明](server/seeds/README.md)。
- **阿里云 OSS**为企业资源图片及订单附件提供私有存储。订单附件支持浏览器上传、图片和 PDF 预览、授权下载及解除引用。见[OSS 配置与验证](docs/order-attachment-oss.md)。

自由维护的业务标签已退役，包括标签字典、标签组及订单、费用、账单的标签关联。普通状态、操作进度和界面页签继续使用。见[业务标签退役契约](.trellis/spec/server/backend/business-tag-retirement.md)。

### 订单入口与验收状态

进入公司工作台后，按品类权限使用下列入口。

| 品类 | 列表 / 新建 | 验收状态 |
| --- | --- | --- |
| 海运出口（SE） | `/orders/sea-export` / `/orders/sea-export/new` | 2026-12-01（UTC）在隔离 PostgreSQL 18.6 实测通过后端 API 主链路。 |
| 海运进口（SI） | `/orders/sea-import` / `/orders/sea-import/new` | 已开放入口，尚未执行同等范围的端到端验收。 |
| 空运出口（AE） | `/orders/air-export` / `/orders/air-export/new` | 已开放入口，尚未执行同等范围的端到端验收。 |
| 空运进口（AI） | `/orders/air-import` / `/orders/air-import/new` | 已开放入口，尚未执行同等范围的端到端验收。 |

陆运和铁路尚未上线。海运出口的实测范围及待验分支见[订单闭环验收记录](docs/plans/海运出口订单闭环验收.md)。

## 技术栈与目录

| 层 | 技术 |
| --- | --- |
| 后端 | Go 1.26.11、Kratos 3.0.0、Protobuf、HTTP/gRPC、Ent 0.14.6、PostgreSQL 16 或更新版本（含 `pg_trgm`） |
| 前端 | React 19.2.7、TypeScript 7.0.2、React Router 8.5.3、React Query 5.103.1、Ant Design 6.6.0、ProComponents 3.1.14-2 |
| 工具链 | Node.js 24.14.1 或更新版本、pnpm 10.33.4、Vite 7.2.2、Biome 2.5.3、Vitest 4.1.10 |

前端版本列出依赖声明的版本基准。见[后端依赖](server/go.mod)、[前端依赖](web/package.json)和[根脚本与工具链](package.json)。

```text
server/
├── api/                 Protobuf 契约及生成的 Go 绑定
├── cmd/                 服务端、roncin-ctl 及辅助命令入口
├── configs/             开发及生产配置模板
├── internal/            领域用例、权限、数据访问、传输与静态资源
├── migrations/          正式 SQL 迁移
└── seeds/               六类行业主数据快照及来源说明
web/
├── config/              路由、代理、主题与 OpenAPI 配置
├── src/                 业务页面、共享能力、组件和生成客户端
├── tests/               前端测试基础设施
└── vite.config.ts       构建与测试入口
scripts/                 开发、构建与验收脚本
docs/                    开发、运维与专项文档
.trellis/spec/           领域、前端及后端规范
```

## 快速上手

准备上表所列的 Node.js、pnpm、Go 和 PostgreSQL，并安装提供 `pg_isready` 的 PostgreSQL 客户端。在本机启动 PostgreSQL，创建空的开发库及可连接的用户，并确保目标库可用 `pg_trgm`。在已克隆的仓库根目录运行以下命令。

```bash
pnpm install --frozen-lockfile
cp -n .env.example .env.local
```

编辑 `.env.local`，将 `DATABASE_SOURCE` 改为真实的本地连接串，并填写 `BOOTSTRAP_ADMIN_USERNAME`、`BOOTSTRAP_ADMIN_DISPLAY_NAME` 和至少 12 位的 `BOOTSTRAP_ADMIN_PASSWORD`。示例用户名为 `admin`，密码由你设置。首次引导要求账号表为空。重复引导定位原初始管理员并补齐有效工作区授权，已有姓名和密码保留。重复执行可省略这三项，如填写用户名，须与原账号一致。模板见[环境变量示例](.env.example)。

```bash
pnpm run ctl:init -with-branches
pnpm run sync:dev
pnpm dev
```

`ctl:init` 执行迁移、管理员引导和行业主数据同步。`-with-branches` 补齐北京（BJ）和成都（CD）默认公司，可按需省略。`sync:dev` 是可选步骤，只在开发库使用，为北京公司写入测试员工、客户、订单与财务数据。`pnpm dev` 检查数据库、应用开发迁移并启动前后端。访问 `http://localhost:8001` 登录，后端 API 可在 `http://127.0.0.1:8000` 访问。也可分别执行 `pnpm run dev:web` 和 `pnpm run dev:server`。

日常拉取更新后，运行 `pnpm run ctl:release` 应用严格迁移并同步公共主数据，再用 `pnpm run ctl:status` 只读检查。命令会加载根目录的 `.env.local`。见[本地开发说明](docs/local-development.md)。

## 行业公共主数据同步

| 快照 | 当前条数 | 范围 |
| --- | ---: | --- |
| 船代 | 29 | 海管家船代候选 |
| 船公司 | 360 | SMDG 班轮船公司及中文对照 |
| 海港 | 4,246 | UN/LOCODE 2025-1 商业海运港口白名单 |
| 航司 | 988 | OpenFlights 与重点航司字典 |
| 机场 | 3,320 | OurAirports 商业民航机场与中文对照 |
| 行政区划 | 3,213 | 中国省、市、区县快照 |

源码环境的日常同步和体检使用 `pnpm run ctl:release` 和 `pnpm run ctl:status`。只需同步已迁移的数据库时，原 `pnpm run sync:all` 的用途已由 `roncin-ctl seed sync -apply` 接替。交付目录中的运维工具可直接执行下列命令。

```bash
./roncin-ctl seed sync
./roncin-ctl seed sync -apply
./roncin-ctl seed status
```

第一条命令离线预览并校验内嵌快照，后两条需要进程环境中的 `DATABASE_SOURCE`。可用 `-only ports,airports` 限定同步范围。商业范围裁剪后，旧的同来源港口和机场记录会自动停用，保留原记录及订单引用。船代只补缺失项，保留管理员维护结果。见[快照来源、解析规则与更换流程](server/seeds/README.md)。

## 📦 生产构建与独立部署

| 目标 | 需要搬到目标机的文件 | 目标环境 |
| --- | --- | --- |
| 只迁移数据库并同步主数据 | **1 个静态二进制** `roncin-ctl`，内嵌全部正式 SQL 迁移及六类行业主数据 | PostgreSQL ≥ 16（含 `pg_trgm`）与 `DATABASE_SOURCE`。空库首次执行 `init` 另需上述三个 `BOOTSTRAP_ADMIN_*` 变量。 |
| 异机搬迁整站，包括前端、后端和迁移同步 | **2 个静态二进制和 1 个配置文件**。`roncin-server` 内嵌前端静态资源，`roncin-ctl` 内嵌迁移和主数据，配置取自 [`server/configs/config.production.yaml`](server/configs/config.production.yaml)。 | 与产物架构匹配的 Linux、PostgreSQL ≥ 16（含 `pg_trgm`）及下表中的环境变量。站点由 systemd 托管并经 HTTPS 反代。 |

目标机无需源码、`seeds/`、`migrations/`、`web/dist/`，也无需安装 Go、Node.js、Redis 或 Docker。数据库须提前创建，迁移用户须能创建 `pg_trgm`，或由数据库管理员提前在目标库安装。搬迁已有业务数据时，先恢复来源库备份到目标 PostgreSQL，并保留 OSS 文件的访问能力。

### 构建与环境变量

在构建机用项目规定版本的 Node.js、pnpm、Go 和 GNU Make 构建与目标 Linux 架构匹配的产物。

```bash
pnpm install --frozen-lockfile && pnpm run build
```

产物位于 `server/bin/roncin-server` 和 `server/bin/roncin-ctl`，均以 `CGO_ENABLED=0` 构建。整站发布使用同一次构建的两个二进制。仅需运维工具时，可单独执行 `make -C server build-ctl`（也可用 `pnpm run build:ctl`）。前端暂存时排除 `.map` 文件。Sentry 前端上报和源码映射上传所需的构建变量见[环境变量示例](.env.example)。

| 用途 | 环境变量与生产默认值 |
| --- | --- |
| 数据库 | `DATABASE_SOURCE` 必填，由服务和运维命令分别从进程环境读取。生产模板关闭启动时自动迁移。 |
| 监听与日志 | `HTTP_ADDR` 默认 `0.0.0.0:8000`，同机反代设为 `127.0.0.1:8000`。`GRPC_ADDR` 默认 `127.0.0.1:9000`。`HTTP_TIMEOUT` 和 `GRPC_TIMEOUT` 默认均为 `30s`。`LOG_LEVEL` 默认 `info`。 |
| Prometheus 指标 | `METRICS_ADDR` 默认 `127.0.0.1:9100`，通过独立监听器提供 `/metrics`，显式设为空可关闭。 |
| 阿里云 OSS | 生产模板的 `OSS_ENABLED` 默认为 `true`，无需文件存储时显式设为 `false`。启用时填写 `OSS_ENDPOINT`、`OSS_REGION`、`OSS_BUCKET`、`OSS_ACCESS_KEY`、`OSS_SECRET_KEY`。企业资源图片和订单附件共用这套配置。见[私有桶、跨域与 RAM 授权](docs/order-attachment-oss.md)。 |
| 钉钉 | `DINGTALK_ENABLED` 默认 `false`。启用登录时配置 `DINGTALK_CLIENT_ID`、`DINGTALK_CLIENT_SECRET`、`DINGTALK_CORP_ID` 和 `DINGTALK_REDIRECT_URI`。审批按需配置 `DINGTALK_APPROVAL_PROCESS_CODE`，以及回调配套的 `DINGTALK_EVENT_TOKEN`、`DINGTALK_EVENT_AES_KEY`。 |
| 通行密钥 | `PASSKEY_ENABLED` 默认 `false`。生产模板的 `PASSKEY_RP_ID`、`PASSKEY_RP_NAME`、`PASSKEY_ORIGIN` 分别默认为 `roncin.com.cn`、`Roncin 后台`、`https://ops.roncin.com.cn`。 |
| 链路追踪 | `OTEL_ENABLED` 默认 `false`。`OTEL_EXPORTER_OTLP_ENDPOINT` 默认 `127.0.0.1:4317`，`OTEL_EXPORTER_OTLP_INSECURE` 生产默认 `false`（本地示例为 `true`），`OTEL_TRACES_SAMPLER_ARG` 默认 `1`。 |

正式登录域名为 **`ops.roncin.com.cn`**。上线前配置 DNS 和 HTTPS 证书。钉钉后台的登录回调与 `DINGTALK_REDIRECT_URI` 均填写 `https://ops.roncin.com.cn/user/login/dingtalk/callback`。启用通行密钥前先确认 HTTPS、RP ID 和来源与正式入口一致。

### 首次上线、日常升级与冒烟

将两个二进制放入目标机的版本目录，例如 `/opt/roncin/releases/2026-12-04`。把生产 YAML 安装到 `/etc/roncin/config.production.yaml`。先向当前运维命令进程注入目标库的 `DATABASE_SOURCE`，首次初始化时另注入管理员变量。凭据保存在受限的运行环境或环境文件中。

**首次上线**，在版本目录对已创建的空库执行以下命令。需要默认分公司时，为 `init` 加上 `-with-branches`。

```bash
cd /opt/roncin/releases/2026-12-04
./roncin-ctl init
./roncin-ctl status
```

**日常升级或搬迁已有库**，先进入维护状态并停止旧服务和后台任务，确认有可恢复的迁移前备份。异机搬迁先恢复数据库备份。进入新版本目录后执行严格迁移、迁移后权限同步和行业数据同步，并检查迁移版本、初始管理员、工作台和六类主数据。

```bash
./roncin-ctl release
./roncin-ctl status
```

迁移或同步失败时暂停发布。命令成功后，在已验证的版本目录切换链接，并按下节配置好单元和反代后启动。

```bash
sudo ln -sfnT "$(pwd -P)" /opt/roncin/current
sudo systemctl daemon-reload
sudo systemctl enable --now roncin-server
```

后续升级切换链接后使用 `sudo systemctl restart roncin-server`。通过反代冒烟后再向用户开放流量。

```bash
curl -fsS https://ops.roncin.com.cn/health/live
curl -fsS https://ops.roncin.com.cn/health/ready
curl -fsSL -o /dev/null https://ops.roncin.com.cn/user/login
curl -sS -o /dev/null -w '%{http_code}\n' https://ops.roncin.com.cn/api/v1/auth/me
```

确认两个探针均返回 200、匿名 `/api/v1/auth/me` 返回 401。再用浏览器登录，检查首页与订单深链接、静态资源、登录后 `/api/v1/auth/me` 返回 200，以及实际 JS 资源名加 `.map` 返回 404。启用了 OSS 时，验证图片和订单附件各自能上传和读取。

**回滚**先停新服务与写流量，保留旧发布目录和配置。确认旧版兼容当前数据库后，可切回旧版本并重新冒烟。若兼容性不明或迁移不兼容，按恢复预案处理备份后产生的写入，再恢复迁移前备份和旧版本。二进制回切无法撤销数据库迁移。见[运维命令指南](docs/roncin-ctl-guide.md)。

### systemd 与 HTTPS 反代

创建系统用户和组 `roncin`，配置仅授权人员可读的 `/etc/roncin/runtime.conf`（至少设置 `DATABASE_SOURCE`），保存以下单元为 `/etc/systemd/system/roncin-server.service`。

```ini
[Unit]
Description=Roncin 国际货代协同管理平台
Wants=network-online.target
After=network-online.target

[Service]
User=roncin
Group=roncin
WorkingDirectory=/opt/roncin/current
EnvironmentFile=/etc/roncin/runtime.conf
ExecStart=/opt/roncin/current/roncin-server -conf /etc/roncin/config.production.yaml
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

单层反代与应用同机时，在环境文件设置 `HTTP_ADDR=127.0.0.1:8000`，并在生产 YAML 的 `server.http` 下启用 `trusted_proxies: ["127.0.0.1/32"]`。Caddy 直接接收公网连接时会设置 `X-Forwarded-For` 和 `X-Forwarded-Proto`，下面同时移除客户端可传入的 `X-Real-IP`。

```caddyfile
ops.roncin.com.cn {
    reverse_proxy 127.0.0.1:8000 {
        header_up -X-Real-IP
    }
}
```

使用 Nginx 时，将下列配置放在该域名的 HTTPS 虚拟主机中。

```nginx
location / {
    proxy_pass http://127.0.0.1:8000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Real-IP "";
}
```

`trusted_proxies` 默认为空，接受 IP 或 CIDR。只有直连对端可信时才解析转发头。服务从右到左取 `X-Forwarded-For` 中首个非可信地址，遇到非法地址或全为可信代理时使用直连地址。缺少该头时才接受单个合法的非可信 `X-Real-IP`，由代理覆盖写入。无效的可信代理配置会阻止服务启动。跨主机反代时，填写 Go 实际看到的代理来源地址，并限制业务端口仅对受控代理开放。

反代保留原始路径并通过 HTTPS 同域提供页面、API 和探针。生产会话使用 Secure Cookie，登录页和认证 API 禁用反代缓存。gRPC 与指标端口留在内网。服务日志可用 `journalctl -u roncin-server` 查看。

## 常用开发指令与规范

| 用途 | 命令 |
| --- | --- |
| 生成契约与前端客户端 | `pnpm run generate:contracts`。分步可用 `make -C server api`、`make -C server config`、`pnpm run generate:web-client`。Buf 版本见 `make -s -C server buf-version`。 |
| 同步权限 | 修改后端权限清单后运行 `pnpm run generate:permission-keys`。迁移后会同步数据库权限，开发库也可单独运行 `pnpm run dev:permit`。 |
| 校验 | `pnpm run check:contracts` 校验生成物，`pnpm run check:fast` 并行执行契约、前端和后端检查，也可单独执行 `pnpm run check:web` 或 `pnpm run check:server`。 |

[文档导航](docs/README.md) · [协作约束](AGENTS.md) · [领域地图](.trellis/spec/domain/architecture-map.md) · [后端规范](.trellis/spec/server/backend/index.md) · [前端规范](.trellis/spec/web/frontend/index.md)
