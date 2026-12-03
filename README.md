# Roncin 国际货代协同管理平台 (Roncin Go Admin)

企业级国际货运代理协同与财务结算一体化管理平台。基于 **Go (Kratos v3 + Ent) + React 19 (Vite + React Router + Ant Design Pro) + PostgreSQL** 架构，单体仓库（Monorepo），支持前后端独立开发热重载，以及生产环境由 Go 服务单一二进制直接提供 API 与前端静态资源同域交付。

---

## 🌟 核心业务特性

- **海运出口订单管理**：海运出口 (FCL/LCL) 状态流转与单证处理（共享主单、运输执行、分单、集装箱、POD 放货凭证），支持拆票、改配及不可变单证历史。
- **海运进口订单管理**：支持录单、海运主单/分单、进口按票服务和到港时间维护。
- **空运进出口订单管理**：支持空运出口和进口录单、共享 MAWB、每票独立 HAWB、运输及计费重确认。空运进口还支持进口按票服务。
- **多币种费用录入工作台**：支持原币/本位币实时折算、汇率基准自动匹配、手动汇率重写与防重校验。
- **财务对账与结算中心**：
  - 双向应收/应付账单管理与批量合并账单 (`BillCreationWorkbench`)。
  - 增值税发票登记、红冲与税率分类。
  - 银行流水核销与智能对账分摊。
  - 业务员/操作提成自动化核算与多维度业绩归属。
- **行业基础主数据**：
  - 集成 ISO 4217 货币代码、标准箱型 (20GP/40HQ 等)、增值税税目。
  - 支持联合国 UN/LOCODE 全球海运港口、IATA 全球民航机场、全国五级行政区划等公共目录的显式同步；数据来源及归档版本见[主数据说明](server/seeds/README.md)。
- **安全与权限体系**：基于后端统一 Manifest 的细粒度 RBAC 权限，支持本地账密、钉钉扫码与钉钉客户端免登。
- **多组织工作区**：顶栏切换当前工作台，页签按用户与工作台隔离；订单新建及独立 HBL 编辑支持持久草稿，订单主详情使用当前输入及未保存离开保护；进入公司须有有效成员资格，角色不再配置数据访问范围。公司经营数据限定当前公司，系统工作台负责公共资料与授权治理，经营业务须切换公司后按具体权限办理。
- **订单附件**：接入阿里云 OSS 私有存储，支持文件上传、图片/PDF 预览、授权下载与解除订单引用；配置方法见[订单附件 OSS 配置](docs/order-attachment-oss.md)。

自由维护的业务标签已退役，普通状态、操作进度和界面页签继续保留，详见[退役契约](.trellis/spec/server/backend/business-tag-retirement.md)。

### 订单入口与验收状态

在公司工作台的「订单管理」中按品类权限进入列表和新建页。

| 品类 | 列表 / 新建 | 当前验收状态 |
| --- | --- | --- |
| 海运出口（SE） | `/orders/sea-export` / `/orders/sea-export/new` | 2026-12-01 UTC 在隔离 PostgreSQL 18.6 实测通过后端 API 主链路。 |
| 海运进口（SI） | `/orders/sea-import` / `/orders/sea-import/new` | 已注册并支持，尚未执行同等强度的端到端长尾验收。 |
| 空运出口（AE） | `/orders/air-export` / `/orders/air-export/new` | 已注册并支持，尚未执行同等强度的端到端长尾验收。 |
| 空运进口（AI） | `/orders/air-import` / `/orders/air-import/new` | 已注册并支持，尚未执行同等强度的端到端长尾验收。 |

陆运（LAND）和铁路（RAIL）未上线。海运出口的具体实测范围及待验分支见[海运出口订单闭环验收](docs/plans/海运出口订单闭环验收.md)。

---

## 🛠️ 技术栈

| 领域 | 核心技术选型 |
| :--- | :--- |
| **后端框架** | Go 1.26.11+, [go-kratos/kratos](https://github.com/go-kratos/kratos) v3, Protocol Buffers / gRPC / HTTP |
| **ORM / 数据库** | [entgo.io/ent](https://entgo.io), PostgreSQL ≥16（使用 pg_trgm 与 GIN 索引支持模糊检索） |
| **依赖注入与安全** | Google Wire, 数据库会话（随机令牌摘要）, Argon2id 密码哈希, OpenTelemetry 链路追踪 |
| **前端架构** | React 19, TypeScript 7.x, React Router v8, React Query v5, [Ant Design](https://ant.design) 6.x, Ant Design ProComponents |
| **前端工具链** | Vite 7, Biome (Lint & Format), Vitest；构建与测试配置入口为 `web/vite.config.ts` |
| **包管理** | pnpm (Workspace Monorepo) |

---

## 📂 项目目录结构

```text
roncin-go-admin/
├── server/                     # 后端 Go 服务
│   ├── api/                    # Protobuf 定义及生成的 gRPC / HTTP 代码
│   ├── cmd/                    # 入口指令
│   │   ├── server/             # 主服务入口
│   │   ├── roncin-ctl/        # 初始化、发版、体检及按需运维命令
│   │   ├── export-permission-manifest/  # 导出权限码清单供前端权限键生成
│   │   └── generate-access-rules/       # 由 Proto 契约生成接口权限规则
│   ├── configs/                # 配置文件 (config.yaml, config.production.yaml)
│   ├── internal/               # 领域业务逻辑 (biz), 数据访问 (data), 传输服务 (service)
│   └── migrations/             # 数据库 SQL 版本迁移脚本库
├── web/                        # 前端 React / Ant Design Pro 应用
│   ├── config/                 # 集中式路由、代理、主题与 OpenAPI 配置
│   ├── vite.config.ts          # Vite 构建与 Vitest 测试入口
│   ├── src/
│   │   ├── components/         # 业务通用模板库 (UI 抽象与 Drawer/Modal 模板)
│   │   ├── pages/              # 业务页面 (海运出口、财务结算、主数据管理等)
│   │   ├── features/           # 跨页面共享的领域能力，经 index.ts 公开
│   │   └── services/           # 自动生成的 OpenAPI 接口请求客户端
├── scripts/                    # 自动化与验收测试脚本
├── docs/                       # 架构设计与本地开发详细文档
├── .env.example                # 环境变量配置模板
└── package.json                # Monorepo 脚本集成入口
```

---

## 🚀 快速上手指南

### 1. 环境准备 (Prerequisites)

- **Node.js** >= `24.14.1`，**pnpm** 版本按根 `package.json` 的 `packageManager`（当前为 `10.33.4`）
- **Go** >= `1.26.11`（以 `server/go.mod` 为准）
- **PostgreSQL** >= `16`

### 2. 克隆项目与安装依赖

```bash
git clone https://github.com/mam15mon/roncin-go-admin.git
cd roncin-go-admin

# 安装根目录及前端依赖
pnpm install
```

### 3. 配置本地环境变量

复制环境配置文件模板：
```bash
cp .env.example .env.local
```
编辑 `.env.local`，填入本地 PostgreSQL 密码及配置：
```dotenv
POSTGRES_DB=roncin_go_admin
POSTGRES_USER=roncin
POSTGRES_PASSWORD=your_local_password
DATABASE_SOURCE=postgresql://roncin:your_local_password@127.0.0.1:5432/roncin_go_admin?sslmode=disable
```

### 4. 数据库初始化

```bash
# 1. 执行数据库结构迁移与基础规则种子导入
pnpm run migrate:server

# 2. 创建唯一初始管理员及独立公司，补齐系统管理与启用公司的管理员授权
pnpm run bootstrap:admin

# 3. 导入公共行业资料（含 29 条船代快照）
pnpm run sync:all
```
> **初始管理员账号**：`admin`
>
> **初始管理员密码**：由 `.env.local` 中的 `BOOTSTRAP_ADMIN_PASSWORD` 指定（必须至少 12 位，命令不会使用任何默认密码）。

`bootstrap:admin` 首次运行要求账号表为空，创建唯一标记的初始管理员；以后重复运行
定位该管理员，补齐系统管理及所有实际启用公司的成员关系和 `administrator` 绑定，
不修改密码/姓名、不替换普通同名账号、不删除已有其他角色。重复补齐不要求密码或姓名；
提供的用户名必须匹配原管理员，系统工作台编码须与原配置一致。
账号表非空但没有或有多个初始管理员、初始账号/系统资格停用或身份配置冲突时明确拒绝。
停用公司、公司管理员角色或原公司成员关系保持停用，逐公司报告原因，需人工恢复后重跑。
可处理项和审计在同一事务提交，数据库错误整次回滚；成功摘要区分新增、已满足、跳过。

后台新建公司要求初始管理员完整有效的系统成员、管理员角色及绑定，缺失时先执行 bootstrap；
公司与其管理员成员/绑定在同一事务建立。系统工作台必须唯一；角色数据范围字段已退役，正式迁移停用的旧 `self` 角色不会由初始化重新启用。公司资格停用时跳过，系统资格失效则整次拒绝。后来手工授予
系统管理员角色的其他账号不会自动加入。部门/团队复用所属公司工作台，不重复加入。
`bootstrap:admin` 会补齐北京（`BJ`）和成都（`CD`）两家默认分公司，自建启用公司也在补齐授权范围。
一键初始化可用 `pnpm run ctl:init`，需要同时补齐默认分公司时加 `-with-branches`。
已完成管理员引导后，可用 `pnpm run bootstrap:admin --seed-branches` 单独补齐默认分公司。

公共港口、机场、船公司、船代等行业资料在迁移完成后通过 `pnpm run sync:all` 导入。系统管理员在
“系统管理”工作台维护公共资料及公司授权；初始管理员通过真实公司成员关系进入公司，使用该公司权限。

开发演示数据在完成 `pnpm run bootstrap:admin` 后执行 `pnpm run sync:dev`，仅用于开发数据库。它写入北京公司的测试员工、
客户、订单和财务数据；不应在生产库执行。系统费用模板用于新公司创建时初始化，
后续修改模板不自动覆盖已有公司的费用配置。

### 5. 启动本地开发服务

```bash
# 一键并行启动前后端（支持热重载）
pnpm dev
```
或分别在独立终端启动：
```bash
# 启动前端 (http://localhost:8001)
pnpm run dev:web

# 启动后端 API (http://127.0.0.1:8000 & gRPC :9000)
pnpm run dev:server
```

打开浏览器访问 `http://localhost:8001`，使用超管账号登录管理平台。

---

## 🌐 行业公共主数据同步

`roncin-ctl seed` 按船代、船公司、海港、航司、机场、行政区划的顺序读取内嵌快照。
源码归档位于 `server/seeds/`，可用 `-seeds-dir` 显式指定外部目录。船代快照共 29 条，只补缺失记录，保留管理员维护结果。

```bash
# 完整离线预览并打印版本和 SHA-256
go -C server run ./cmd/roncin-ctl seed sync

# 写入全部公共资料，随后查看本地快照与数据库的同步状态
pnpm run sync:all
pnpm run sync:status

# 仅写入海港和机场
go -C server run ./cmd/roncin-ctl seed sync -only ports,airports -apply

# 换版时同时提供 ZIP 和配套中文表
pnpm run sync:unlocode -source /path/to/loc252csv.zip -chinese-source /path/to/ports.zh-CN.csv -release 2025-2
```

源码脚本会加载 `.env.local`。直接执行时，`status` 和 `sync -apply` 需要为进程提供
`DATABASE_SOURCE`。未变更且同源条数吻合的数据集会跳过，必要时以 `-force` 重同步。
行政区划默认读取内嵌的 `china-regions.json`，可通过 `-only regions -fetch-regions -write-regions-snapshot` 联网刷新源码快照。
单独构建工具使用 `pnpm run build:ctl`。各来源、版本及参数见[种子说明](server/seeds/README.md)。

---

## 💻 常用开发指令

### 代码生成与权限同步

安装 workspace 依赖和 `make -C server init` 指定的 Buf 版本后，可运行
`pnpm run generate:contracts` 重新生成全部契约产物。`pnpm run check:contracts`
从当前源文件在临时目录重新生成，并对照工作区产物输出差异。CI 使用同一门禁。

```bash
# 修改 server/api/**/*.proto 后先生成 Go 绑定、服务端 OpenAPI 与接口权限规则
make -C server api

# 再从生成的 OpenAPI 更新前端输入、请求客户端和 Proto 常量
pnpm run generate:web-client

# 修改后端权限 Manifest 后同步前端权限键
pnpm run generate:permission-keys

# 权限清单 (access.Manifest) 由 pnpm run migrate:server 在迁移后自动同步并补挂至系统管理员；
# 如需在不执行迁移的情况下手工同步，可单独运行：
pnpm run dev:permit
```

### 代码检查与自动化测试

```bash
# 全栈验收优先使用并行门禁（契约、前端和后端并行）
pnpm run check:fast

# 前端代码静态检查与单元测试 (Biome + Vitest)
pnpm run check:web

# 后端代码检查、单元测试与漏洞扫描
pnpm run check:server

# 开发过程中按改动范围选择定向测试，完整命令与阶段要求见 AGENTS.md
```

既有业务验收脚本与单元测试门禁分开使用。运行前核对当前契约、目标数据库和数据写入范围；
集成测试的跳过结果不计为真实数据库验证通过。海运出口脚本的执行范围见
[验收说明](docs/plans/海运出口订单闭环验收.md#执行门禁)。

### 继续开发的规范入口

- [文档导航](docs/README.md)：开发、专项规范与历史计划的统一入口。
- [协作约束](AGENTS.md)：变更边界、生成流程、验证和提交要求。
- [领域地图](.trellis/spec/domain/architecture-map.md)：核心业务链路与代码定位。
- [服务端规范](.trellis/spec/server/backend/index.md)：分层、事务、权限和领域契约。
- [前端规范](.trellis/spec/web/frontend/index.md)：页面模板、请求状态和能力复用。

---

## 📦 生产构建与独立部署

### 正式登录域名

正式登录域名确定为 **`ops.roncin.com.cn`**，访问地址为 `https://ops.roncin.com.cn`。
这是已选定的部署地址，目前不代表 DNS、HTTPS 证书和上线配置已经完成。

启用时同步配置：

- DNS 解析与 HTTPS 证书。
- 钉钉开放平台及后端回调地址：`https://ops.roncin.com.cn/user/login/dingtalk/callback`。
- 通行密钥：`PASSKEY_RP_ID=roncin.com.cn`、`PASSKEY_ORIGIN=https://ops.roncin.com.cn`；
  完成正式迁移和 HTTPS 配置后再开启 `PASSKEY_ENABLED`。

### 运行依赖与发布产物

生产在 Linux 上由 systemd 托管静态 `roncin-server`，经 HTTPS 反代同域提供前端、
`/api/*` 和 `/health/*`。应用的最小运行依赖是 PostgreSQL ≥16（含 `pg_trgm` 扩展），
无需 Redis、消息队列、Docker、Go 或 Node.js。确保目标库可用 `pg_trgm`，并允许迁移角色
创建该扩展，或事先由数据库管理员安装到目标库。

- 企业资源图片使用 S3 兼容存储，生产配置默认开启。启用时设置 `OBJECT_STORAGE_*` 对应的
  区域、桶和访问凭据，兼容服务按需设置端点。无需图片存储时显式设 `OBJECT_STORAGE_ENABLED=false`。
- 订单附件 OSS、钉钉、WebAuthn（通行密钥）默认关闭，分别按需设置
  `ORDER_ATTACHMENT_OSS_ENABLED=true`、`DINGTALK_ENABLED=true`、`PASSKEY_ENABLED=true`
  并填写相应配置。订单附件配置见 [OSS 接入说明](docs/order-attachment-oss.md)。

在构建机使用项目要求版本的 Node.js、pnpm、Go 和 GNU Make，并安装依赖：

```bash
pnpm install --frozen-lockfile
pnpm run build
```

生产只交付同一次构建的 `server/bin/roncin-server` 和 `server/bin/roncin-ctl` 两个
静态二进制，均以 `CGO_ENABLED=0` 构建。前端资源内嵌在服务中，SQL 迁移与六类行业种子内嵌在
运维工具中，发布包无需附带资源目录。`web/dist/` 是构建机上的中间产物，包含可供 Sentry 上传的
source map，服务暂存步骤会排除 `.map` 文件。运行配置以
[生产配置模板](server/configs/config.production.yaml) 为起点，凭据从环境变量注入。

### 上线、升级与回滚

1. **备份数据库。** 升级时将入口置于维护状态并停止旧应用进程，避免旧 worker 和业务请求
   在备份或迁移期间写库。取得并确认可恢复的迁移前备份，保留旧发布目录和配置版本。
2. **初始化或升级。** 在新发布目录为运维进程注入目标库的 `DATABASE_SOURCE`。

   - 首次上线向进程提供 `BOOTSTRAP_ADMIN_USERNAME`、`BOOTSTRAP_ADMIN_DISPLAY_NAME` 和
     `BOOTSTRAP_ADMIN_PASSWORD`，执行 `./roncin-ctl init`。同时补齐北京、成都默认分公司时加 `-with-branches`。
   - 日常升级执行 `./roncin-ctl release`。命令严格校验并应用迁移、执行迁移后同步、更新行业主数据，
     数据集内容与同源计数吻合时跳过。
   - 随时执行 `./roncin-ctl status` 只读检查迁移版本和校验和、系统工作台、管理员、分公司及六类行业数据。

   初始化或升级失败时中止发布。迁移和行业快照有新版本时，更新源码归档后重新构建并交付两个二进制，
   再执行 `./roncin-ctl release`。需要显式使用外部资源时传 `-dir`（迁移）或 `-seeds-dir`（种子）。
3. **启动新版本。** 将 `/opt/roncin/current` 指向新发布目录，确认配置中
   `data.database.auto_migrate: false`，再通过 systemd 启动服务。
4. **冒烟。** 检查 `/health/live` 和 `/health/ready` 返回 HTTP 200；验证首页 `/`、
   登录页 `/user/login` 和一个 SPA 深链接返回 HTML。从受控 HTTPS 入口实际登录，
   确认登录后的 `/api/v1/auth/me` 返回 200，未登录返回 401。检查静态资源加载并确认
   `/assets/index.js.map` 或实际 JS 资源名加 `.map` 返回 404。
5. **切流。** 冒烟通过后解除维护状态或将反代上游切到已验证的新实例。

回滚时先停止新版本与写流量。若已确认旧版本兼容当前 Schema 和数据，切回旧二进制
及其配置后重新冒烟。若迁移与旧版不兼容或兼容性不明，按恢复预案还原迁移前备份，
再启动旧版本。恢复前处理备份后产生的写入，避免丢失需要保留的数据；二进制回切本身
不会撤销数据库变更。

### systemd 与 HTTPS 反代

创建专用系统用户和组 `roncin`，将以下单元放在
`/etc/systemd/system/roncin-server.service`。由受限权限的
`/etc/roncin/runtime.conf` 为 systemd 提供环境变量，至少配置 `DATABASE_SOURCE`，
按需配置外部集成。同机部署单层 HTTPS 反代时，生产 YAML 中的 `server` 配置如下
（保留模板中其余字段）。

```yaml
server:
  http:
    addr: 127.0.0.1:8000
    trusted_proxies: ["127.0.0.1/32"]
  grpc:
    addr: 127.0.0.1:9000
```

```ini
[Unit]
Description=Roncin Go Admin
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

完成迁移并切换发布目录后执行 `sudo systemctl daemon-reload` 和
`sudo systemctl enable --now roncin-server`。后续升级启动新版本时使用
`sudo systemctl restart roncin-server`。日志使用 `journalctl -u roncin-server` 查看。

Caddy 同机反代示例：

```caddyfile
ops.roncin.com.cn {
    reverse_proxy 127.0.0.1:8000 {
        header_up -X-Real-IP
    }
}
```

Caddy 直接接收公网请求时保留站点 `Host`，并按连接生成 `X-Forwarded-For` 和
`X-Forwarded-Proto`。上例同时移除传入的 `X-Real-IP`。

Nginx 在同一域名的 HTTPS 虚拟主机中使用以下配置。单层入口使用连接的来源地址覆盖
`X-Forwarded-For`，并移除传入的 `X-Real-IP`。

```nginx
location / {
    proxy_pass http://127.0.0.1:8000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Real-IP "";
}
```

`server.http.trusted_proxies` 接受单个 IP 或 CIDR 组成的 YAML 列表，默认空列表。
只有直连对端命中该列表时，服务才读取转发头。服务从右向左跳过可信代理，
使用首个非可信 IP，忽略其左侧内容；若到达该边界前出现非法地址，或整条链只有
可信跳点，则使用直连对端 IP。只有缺少 `X-Forwarded-For` 时才接受单个合法、
非可信网段的 `X-Real-IP`，使用这项回退的代理必须自行覆盖该头。无效的代理
IP 或 CIDR 会阻止服务启动。

代理异机部署时按 Go 实际看到的代理来源 IP 配置，并在网络层限制只有这些代理能访问
Go 的 HTTP 端口。仅把受控代理加入列表。登录和找回密码的来源 IP 限流、请求审计及
新建登录会话共用该解析结果。

两种反代均将原始路径转发到 Go，统一提供 SPA、API 和探针。生产会话 Cookie 的
`Secure` 由 `security.session.secure: true` 固定启用；反代对外提供 HTTPS，并按
实际连接设置 `X-Forwarded-Proto`。反代不缓存登录页或认证 API，gRPC 不对公网开放。
