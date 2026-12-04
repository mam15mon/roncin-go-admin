# roncin-ctl 使用手册

## 1. 概览与数据分层

| 数据类别 | 内容 | 初始化与更新入口 |
| --- | --- | --- |
| 迁移内建字典 | 正式 SQL 创建表结构并填充币种、计费单位等系统字典。迁移后同步权限清单、补齐默认订单选项，回填工作台锚点和候选拼音检索键。 | `init`、`release` 或 `migrate` |
| 管理员与组织引导 | 创建系统工作台和初始管理员，补齐其可用工作台的授权。按需补建北京 `BJ`、成都 `CD` 默认分公司。 | 首次上线用 `init`，后续定向补齐用 `bootstrap` |
| 行业参考主数据 | 当前六类快照共同步 **12,156 条**，其中船代 29、船公司 360、商业海港 4,246、航司 988、商业机场 3,320、行政区划 3,213。数据库体检另列库内总数与启用数。 | `init`、`release` 或 `seed sync -apply` |
| 开发演示数据 | 测试员工、客商、订单、费用、账单、核销及提成方案等演示数据。 | 仅开发库运行 `pnpm run sync:dev` |

生产交付同一次构建的两个静态二进制。`roncin-server` 内嵌前端静态资源，`roncin-ctl` 内嵌正式 SQL 迁移和六类行业快照。常规初始化、发版和体检只需连接目标 PostgreSQL，发布包无需附带迁移、种子或前端资源目录，运维工具也无需访问外网或 `/tmp`。服务的运行配置和数据库凭据由目标环境提供。 [迁移内嵌清单](../server/migrations/embed.go) · [种子内嵌清单](../server/seeds/embed.go)

## 2. 三条核心命令

| 场景 | 生产发布目录 | 本地仓库根目录 |
| --- | --- | --- |
| 首次初始化 | `./roncin-ctl init` | `pnpm run ctl:init` |
| 日常发版 | `./roncin-ctl release` | `pnpm run ctl:release` |
| 只读体检 | `./roncin-ctl status` | `pnpm run ctl:status` |

本地快捷命令读取仓库根目录的 `.env.local`（文件存在时），参数直接附在脚本名后，例如 `pnpm run ctl:init -with-branches`。直接执行二进制或 `go run` 时，需由调用环境提供所需变量。

## 3. 环境变量

| 变量 | 默认值 | 何时设置 |
| --- | --- | --- |
| `DATABASE_SOURCE` | 无 | 所有访问数据库的操作必填，值为目标 PostgreSQL 连接串。离线种子预览和只刷新行政区划快照可省略。 |
| `BOOTSTRAP_ADMIN_USERNAME` | 无 | 首次创建管理员时必填，读取时去除首尾空白并转成小写。补齐时可留空，填写时须匹配原初始管理员。 |
| `BOOTSTRAP_ADMIN_PASSWORD` | 无 | 首次创建管理员时必填，至少 12 个字节。再次引导沿用已有密码。 |
| `BOOTSTRAP_ADMIN_DISPLAY_NAME` | 无 | 首次创建管理员时必填。再次引导沿用已有显示名。 |
| `BOOTSTRAP_ORGANIZATION_CODE` | `SYSTEM` | 系统工作台编码。若首次使用自定义编码，后续执行 `init` 或普通 `bootstrap` 时继续提供该编码。 |
| `BOOTSTRAP_ORGANIZATION_NAME` | `系统管理` | 首次创建系统工作台时的名称。 |

生产从部署环境注入连接串和引导凭据。开发配置以 [`.env.example`](../.env.example) 为起点，真实凭据只保存在本地配置中。

## 4. 生产环境操作

### 构建与交付

在构建机的仓库根目录执行以下命令。完整构建会先构建并暂存前端，再生成两个二进制。

```bash
pnpm install --frozen-lockfile
pnpm run build
```

已暂存当前版本前端资源时，可以单独构建二进制。下面给出本机构建和交叉编译两种用法，目标是 Linux ARM64 时选第二条，Linux x86-64 使用 `GOARCH=amd64`。

```bash
make -C server build
GOOS=linux GOARCH=arm64 make -C server build
```

交付 `server/bin/roncin-server` 与 `server/bin/roncin-ctl`。两个构建目标都设置 `CGO_ENABLED=0`，同一输出路径会被后一次构建覆盖。服务配置以[生产配置模板](../server/configs/config.production.yaml)为起点，并保持 `data.database.auto_migrate: false`。

### 首次空库建库

先创建目标空 PostgreSQL 数据库并授予迁移账号所需权限。确保库支持 `pg_trgm`，并允许迁移账号创建该扩展，或由数据库管理员预先安装。进入发布目录，注入 `DATABASE_SOURCE` 和三个 `BOOTSTRAP_ADMIN_*` 变量，按需二选一。

```bash
# 只引导系统工作台和初始管理员，分公司按实际业务设置
./roncin-ctl init

# 同时补建默认分公司 BJ、CD 并为初始管理员补齐可用授权
./roncin-ctl init -with-branches
```

两条命令都会严格迁移、执行迁移后步骤、引导管理入口、同步六类行业主数据，再输出体检。已有账号的库会查找唯一初始管理员来补齐授权。按需在已初始化的库补建默认分公司，可以执行 `./roncin-ctl bootstrap -seed-branches`。

### 日常发版升级

1. 进入维护窗口，暂停业务写入并取得可恢复的数据库备份。以下命令使用支持 `pg_dump` 的 PostgreSQL 连接串，备份写入当前目录。

   ```bash
   backup="roncin-$(date -u +%Y%m%dT%H%M%SZ).dump"
   pg_dump --format=custom --file="$backup" --dbname="$DATABASE_SOURCE" && pg_restore --list "$backup"
   ```

2. 停止旧服务，确认后台进程已退出。进入**新版本发布目录**，确认 `DATABASE_SOURCE` 指向目标库后执行发版。[systemd 配置示例](../README.md#-生产构建与独立部署)

   ```bash
   sudo systemctl stop roncin-server &&
   ./roncin-ctl release
   ```

   `release` 严格校验并应用迁移，执行迁移后步骤，然后同步行业主数据。六类数据的来源、内容哈希及同源计数均满足跳过条件时，种子同步通常约 1 秒完成跳过，实际取决于机器和数据库。时间还需另计迁移及体检，尤其是首次导入或内容变更时。

3. `release` 成功后，把 systemd 使用的发布路径切到新版本，再启动服务。在仓库示例的单机部署中，`/opt/roncin/current` 是发布目录的符号链接。可从新发布目录执行以下命令，检查成功后再恢复流量。

   ```bash
   sudo ln -sfnT "$PWD" /opt/roncin/current &&
   sudo systemctl start roncin-server &&
   curl -fsS http://127.0.0.1:8000/health/live &&
   curl -fsS http://127.0.0.1:8000/health/ready
   ```

   迁移或同步失败时停止发版并查看错误及体检结果。迁移按文件提交，行业主数据按数据集提交，失败前已成功的步骤可能已经写入。

### 环境体检

```bash
./roncin-ctl status
```

| 输出 | 怎么看 |
| --- | --- |
| 数据库迁移 | 核对来源、当前与最新版本、已应用及待应用数量。发版完成后待应用应为 `0`，并确认无校验和漂移和本地缺失已应用迁移。`已初始化` 表示迁移记录表已存在。 |
| 管理入口与组织 | 确认系统工作台和初始管理员各有且仅有一项，两者都应显示启用。启用分公司处显示全部启用公司的数量和编码。 |
| 行业参考主数据 | 核对六类数据的总数、启用数、本地版本、上次版本及同步时间。`最新` 表示来源、哈希、计数与版本通过检查。出现差异时按表后给出的 `seed sync` 命令处理。 |

`status` 只读，漂移和待更新通过文本报告。即使命令退出码为 `0`，也要查看这三块输出。

## 5. 本地开发速查

在仓库根目录准备依赖和 `.env.local`，并启动本机 PostgreSQL，确保配置对应的开发库和账号已创建。首次冷启动依次执行 `pnpm run ctl:init` 和 `pnpm dev`，需要 `BJ`、`CD` 时改用 `pnpm run ctl:init -with-branches`。[本地环境准备](local-development.md)

| 用途 | 命令 | 行为 |
| --- | --- | --- |
| 启动开发服务 | `pnpm dev` | 检查 PostgreSQL 并执行 `migrate:dev`，随后启动前后端。管理员、行业数据和演示数据由各自命令初始化。 |
| 开发库迁移 | `pnpm run migrate:dev` | 读取 `server/migrations/` 并允许重录已应用迁移的校验和。 |
| 开发库发版 | `pnpm run ctl:release` | 先执行严格迁移，再从内嵌归档同步六类行业数据。 |
| 开发库体检 | `pnpm run ctl:status` | 只读检查迁移、管理入口及六类行业数据。 |
| 注入演示数据 | `pnpm run sync:dev` | 先完成管理员初始化，再幂等写入开发样例。 |

**严禁在生产环境执行 `pnpm run sync:dev`。**

## 6. 更新迁移与行业主数据

### 新增正式 SQL 迁移

1. 按 Ent Schema 的变更生成并审阅新 SQL，放入 `server/migrations/`，命名为 14 位版本号加下划线和小写描述，以 `.sql` 结尾。新版本必须排在已有迁移链尾。已应用的生产 SQL 保持原文件名及内容。
2. 分别在空的验证库和保留上个版本的验证库严格验证。从仓库根目录运行 `pnpm run migrate:server`，再运行 `pnpm run ctl:status` 核对版本与校验和。命令执行前先确认 `DATABASE_SOURCE` 指向对应验证库。
3. 将 Schema 和正式 SQL 一并提交。内嵌规则自动拾取 `*.sql`，重新执行 `pnpm run build`，按日常发版步骤用新二进制执行 `./roncin-ctl release`。 [迁移读取与检查规则](../server/internal/platform/migration/runner.go)

### 更新海港、机场、航司、船司和船代归档

在 `server/seeds/` 更新下表的归档。四类配套中文 CSV 须按新底表解析后的代码和英文身份同步更新，保持完整覆盖。若改动归档文件名，同时修改内嵌清单和 CLI 默认文件名。机场和船代的归档版本标签由代码设定，换版时同步核对。 [底表与中文字段说明](../server/seeds/README.md) · [数据集清单](../server/cmd/roncin-ctl/internal/seed/cli.go) · [版本识别](../server/cmd/roncin-ctl/internal/seed/loaders.go)

| `-only` 值 | 底表或快照 | 配套中文 CSV | 当前同步条数 |
| --- | --- | --- | ---: |
| `ports` | `loc251csv.zip` | `ports.zh-CN.csv` | 4,246 |
| `airports` | `airports.csv` | `airports.zh-CN.csv` | 3,320 |
| `airlines` | `airlines.dat` | `airlines.zh-CN.csv` | 988 |
| `shipping-lines` | `SMDG_Liner-codes-list-20260903.xlsx` | `shipping-lines.zh-CN.csv` | 360 |
| `shipping-agents` | `shipping-agents.hgj.20261027.json` | 无，名称在 JSON 内 | 29 |

海港和机场的条数以商业筛选结果为准。写入同步时，存储层会自动将本次筛选结果中缺失的旧同源记录设为 `enabled=false`，保留数据库记录和既有订单引用。

在仓库根目录预览更新后的五类归档。`go -C server` 将工作目录切换到 `server/`，此处的 `seeds` 指 `server/seeds/`。检查版本、有效条数、中文覆盖和 SHA-256。确认 `.env.local` 指向开发验证库后，再同步并检查库内状态。

```bash
go -C server run ./cmd/roncin-ctl seed sync -seeds-dir seeds -only ports,airports,airlines,shipping-lines,shipping-agents
pnpm run ctl:release
pnpm run ctl:status
```

提交归档及相关源文件，再执行 `pnpm run build`。常规上线用新二进制运行 `./roncin-ctl release`。四类双文件数据集的内容哈希同时覆盖底表与中文 CSV，单独更新中文 CSV 也会触发比对。

### 联网刷新中国行政区划快照

在能访问民政部数据源的构建机或开发机，从仓库根目录执行。第一条命令写入 `server/seeds/china-regions.json`，第二条离线复读并校验写出的快照。两条命令都省略 `-apply`，只更新或检查归档。

```bash
go -C server run ./cmd/roncin-ctl seed sync -only regions -fetch-regions -write-regions-snapshot -seeds-dir seeds
go -C server run ./cmd/roncin-ctl seed sync -only regions -seeds-dir seeds
git diff -- server/seeds/china-regions.json
```

核对分级条数、变更内容和来源后，执行下列命令提交快照。需要先在已迁移的开发库验证时，
由环境提供该库的 `DATABASE_SOURCE`，运行 `go -C server run ./cmd/roncin-ctl seed sync -only regions -apply`。
随后重新构建并随正常发版离线同步。 [快照格式](../server/seeds/china-regions.md)

```bash
git commit --only -m 'chore(seeds): 更新中国行政区划快照' -- server/seeds/china-regions.json
```

### 生产应急热修

现有二进制可读取外部资源。先确认目标库并备份。迁移目录须含完整 SQL 链及所有已应用文件的原始版本，种子目录须按 CLI 当前约定命名，整批发版需备齐六类数据。把实际绝对路径填入以下提示。

```bash
read -r -p '完整 SQL 迁移目录的绝对路径：' migrations_dir
read -r -p '完整种子目录的绝对路径：' seeds_dir
./roncin-ctl status -dir "$migrations_dir" -seeds-dir "$seeds_dir" &&
./roncin-ctl release -dir "$migrations_dir" -seeds-dir "$seeds_dir"
```

只更新迁移时，可用 `./roncin-ctl migrate -dir "$migrations_dir"`。只更新一个数据集时，以下以机场为例，填写完整的底表和中文 CSV 路径，先预览，再执行写入。

```bash
read -r -p '机场底表 CSV 的绝对路径：' airports_source
read -r -p '配套中文 CSV 的绝对路径：' airports_chinese
./roncin-ctl seed sync -only airports -source "$airports_source" -chinese-source "$airports_chinese" &&
./roncin-ctl seed sync -only airports -source "$airports_source" -chinese-source "$airports_chinese" -apply
```

需要跳过哈希快路径时，在写入命令末尾加 `-force`，整批 `release` 则用 `-force-seed`。机场通过 `-source` 读入时默认以底表 SHA-256 的前 12 个十六进制字符作为版本标签，带 `sha256:` 前缀。需要固定版本时加 `-release`。

热修完成后，把同一批文件纳入仓库归档。旧二进制的默认 `status` 会对照旧内嵌文件，可先将文件按约定命名放入完整外部种子目录，再用 `-seeds-dir` 核对。`status` 的本地版本列仍按归档识别规则得出。重新构建交付前，后续发版须继续使用确认过的外部归档，避免旧快照再次同步。

## 7. 全量命令与参数

以下参数均写在对应子命令之后。字符串参数默认空，布尔开关默认 `false`。`-h` 和 `--help` 可查看帮助。

| 命令 | 参数 | 作用与默认行为 |
| --- | --- | --- |
| `init` | `-dir`、`-seeds-dir`、`-force-seed`、`-skip-seed`、`-with-branches` | 严格迁移、引导管理员、同步行业数据并体检。默认用内嵌资源，同步种子，且不补建 `BJ`、`CD`。 |
| `release` | `-dir`、`-seeds-dir`、`-force-seed`、`-skip-seed` | 严格迁移、同步行业数据并体检。默认用内嵌资源并同步种子。 |
| `status` | `-dir`、`-seeds-dir` | 只读体检三块状态，默认比对内嵌资源。 |
| `migrate` | `-dir`、`-allow-checksum-repair` | 执行迁移及迁移后步骤。默认内嵌、严格校验。`-allow-checksum-repair` 仅限开发环境重录校验和。 |
| `bootstrap` | `-dir`、`-sync-permissions`、`-seed-branches` | 默认严格应用正式 SQL，再引导初始管理员并补建默认分公司。`-sync-permissions` 仅同步权限清单。`-seed-branches` 在已初始化的库补齐默认分公司和初始管理员授权。两者同时传时只执行权限同步。两种单项操作均不读取 `-dir`。 |
| `seed sync` | `-seeds-dir`、`-only`、`-apply`、`-force`、`-fetch-regions`、`-write-regions-snapshot`、`-source`、`-chinese-source`、`-release` | 默认离线预览内嵌的全部六类数据。 |
| `seed status` | `-seeds-dir` | 只读检查行业数据，默认对照全部六类内嵌数据。 |

| 参数 | 默认值 | 使用规则 |
| --- | --- | --- |
| `-dir` | 空，使用内嵌迁移 | 指定完整迁移目录，路径相对 CLI 工作目录解析。 |
| `-seeds-dir` | 空，使用内嵌种子 | 指定种子目录。pnpm 快捷命令下的相对种子路径随 `INIT_CWD` 解析，裸二进制通常以当前目录为基准。热修优先用绝对路径。 |
| `-force-seed` | `false` | 对六类行业数据执行完整比对。配合 `-skip-seed` 时跳过同步。 |
| `-skip-seed` | `false` | 跳过行业数据写入。末尾体检仍会读取并校验输入归档。 |
| `-with-branches` | `false` | 仅 `init` 支持，补建 `BJ`、`CD` 默认分公司。 |
| `-only` | 空，选全部 | 逗号分隔的数据集键：`shipping-agents`、`shipping-lines`、`ports`、`airlines`、`airports`、`regions`。`unlocode` 是 `ports` 的别名。 |
| `-apply` | `false` | 向数据库写入所选数据集。省略时只准备和校验源文件。 |
| `-force` | `false` | 配合 `-apply` 跳过已记录哈希的快速判定，重新比对、同步并记录元数据。 |
| `-source` | 空，沿用归档底表 | 要求 `-only` 只选一项。可传本地文件，仅航司支持 HTTP(S) URL。与 `-fetch-regions` 互斥。 |
| `-chinese-source` | 空，自动选配套表 | 要求 `-only` 只选船司、海港、航司、机场之一。自定义本地底表默认取同目录的约定文件名，远程航司底表须显式传入本地中文 CSV。 |
| `-release` | 空，按数据集识别 | 要求 `-only` 只选一项，覆盖该数据集的版本标签。海港从 ZIP 内文件名识别版本，识别不到时须显式填写。 |
| `-fetch-regions` | `false` | 联网抓取民政部行政区划，要求选中 `regions`。 |
| `-write-regions-snapshot` | `false` | 必须配合 `-fetch-regions`。将结果写到 `-seeds-dir` 中的 `china-regions.json`。省略目录时查找 `seeds/` 或 `server/seeds/`。 |

## 8. 常见状态与排错

| 状态或报错 | 原因与操作 |
| --- | --- |
| 未同步 | 尚无该数据集的同步记录。已迁移的库可跑 `./roncin-ctl seed sync -apply`。尚未初始化时先按首次建库流程执行。 |
| 待更新 | 本地归档的来源或哈希与上次不同。先核对归档，再按状态输出给出的 `-only` 命令写库。 |
| 计数漂移 | 来源及哈希相同，但库内同源计数与同步记录不符。停用的同来源记录也计入。船代仅在记录数非正或实际同源数低于记录数时报漂移。先排查手工删除或来源变更，再按提示同步。 |
| 版本不同而哈希相同 | 状态同样显示 `待更新`，普通同步仍会按哈希跳过。用状态提示中的 `seed sync -only … -apply -force` 重新比对并记录预期版本。 |
| 迁移校验和漂移或本地缺失迁移 | 生产严格迁移会拒绝执行。取回原版 SQL 或改用含完整历史的发布包，后续 DDL 以新迁移追加。开发库可用 `pnpm run migrate:dev` 重录校验和，重录只更新迁移记录。 |
| `manual` 来源占用同一代码 | 船司、海港、航司、机场会在写入时检查同码来源，航司和机场还检查各自的相关唯一标识。`manual` 等其他来源冲突会报错，即使加 `-force` 也受保护。先人工核实冲突记录与引用，再处理冲突。 |
| `dev-seed` 来源占用同一代码 | 上述四类目录允许行业来源接管同码的开发种子，并保留既有记录 ID。船代另有规则，按代码只补缺，保留已有行和管理员修改。 |

命令解析与状态判定以仓库实现为准。 [运维命令](../server/cmd/roncin-ctl/internal/ops/cli.go) · [种子命令](../server/cmd/roncin-ctl/internal/seed/cli.go) · [种子状态](../server/cmd/roncin-ctl/internal/seed/status.go)
