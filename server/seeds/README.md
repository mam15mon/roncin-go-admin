# 行业公共主数据

本目录归档六类可离线同步的行业数据。官方代码和英文身份以归档底表为准，项目中文对照逐行记录类别和来源。以下数量为当前快照的同步规模，库内总数可能包含已停用的历史记录和手工资料。

## 快照与来源

| 数据集 | 条数 | 归档与来源 |
| --- | ---: | --- |
| 船代 | 29 | `shipping-agents.hgj.20261027.json`，海管家 2026-10-27 的订单船代候选快照。见[来源与映射](shipping-agents.md)。 |
| 船公司 | 360 | `SMDG_Liner-codes-list-20260903.xlsx` 与 `shipping-lines.zh-CN.csv`。见[中文编制与同步](shipping-lines.zh-CN.md)、[SMDG 班轮代码表](https://smdg.org/documents/smdg-liner-code-list/)。 |
| 海港 | 4,246 | `loc251csv.zip` 与 `ports.zh-CN.csv`，从 UN/LOCODE 2025-1 的 17,524 个有效海港中按商业白名单筛选。见[白名单与中文编制](ports.zh-CN.md)、[UNECE 代码表](https://unece.org/trade/cefact/unlocode-code-list-country-and-territory)。 |
| 航司 | 988 | `airlines.dat`、重点航司字典与 `airlines.zh-CN.csv`。见[中文编制与同步](airlines.zh-CN.md)、[OpenFlights 数据](https://openflights.org/data.html)。 |
| 机场 | 3,320 | `airports.csv` 与 `airports.zh-CN.csv`，从 OurAirports 2026-10-27 归档的 9,053 个有效 IATA 机场中筛选商业民航机场。见[筛选与中文编制](airports.zh-CN.md)、[OurAirports 数据](https://ourairports.com/data/)。 |
| 行政区划 | 3,213 | `china-regions.json`，民政部省、市、区县快照。见[行政区划来源与结构](china-regions.md)。 |

`SMDG-Terminal-Code-List-v20260609.xlsx` 为港口白名单的编制参考，码头与泊位表未接入运行时同步，也未内嵌。见[SMDG 码头代码表](https://smdg.org/documents/smdg-terminal-code-list/)。

## 同步与异机交付

`roncin-ctl` 同时内嵌[六类快照](embed.go)和[全部正式 SQL 迁移](../migrations/embed.go)。只迁移和同步数据库时，可用 `pnpm run build:ctl` 单独构建，只搬运 `server/bin/roncin-ctl`，并在目标机注入 `DATABASE_SOURCE`。空库首次用 `./roncin-ctl init` 并提供初始管理员变量。日常用 `./roncin-ctl release` 执行严格迁移及同步，用 `./roncin-ctl status` 检查结果。整站还需交付同一次构建的 `roncin-server` 和生产配置。见[生产部署与环境变量](../../README.md#-生产构建与独立部署)。

源码环境的日常发版和体检使用 `pnpm run ctl:release` 和 `pnpm run ctl:status`。只操作已迁移库的行业资料时，原 `pnpm run sync:all` 由 `seed sync -apply` 接替。以下命令在仓库根目录执行，写库和查看状态前先向进程注入目标库的 `DATABASE_SOURCE`。

```bash
# 离线预览内嵌快照，校验内容并显示版本、条数和 SHA-256
go -C server run ./cmd/roncin-ctl seed sync

# 写入全部资料并查看库内同步状态
go -C server run ./cmd/roncin-ctl seed sync -apply
go -C server run ./cmd/roncin-ctl seed status

# 用已构建的工具只同步海港和机场
./server/bin/roncin-ctl seed sync -only ports,airports -apply
```

`-only` 支持 `shipping-agents`、`shipping-lines`、`ports`（别名 `unlocode`）、`airlines`、`airports`、`regions`。预览无需数据库。`ctl:release` 和 `ctl:status` 会读取 `.env.local`，直接执行 CLI 时由调用方提供环境变量。

同步复用同码同源记录的 ID。被商业范围裁剪排除的旧同源港口和机场会自动停用，数据库记录及既有订单引用继续保留。船代按类型和代码补缺，保留管理员维护结果，且不自动停用旧项。正式目录可接管同码的 `dev-seed` 资料，其他来源的同码冲突会拒绝写入。

数据集同步在同一事务中写入数据和同步元数据。底表和中文表共同参与双文件数据集的 SHA-256 指纹。指纹及同源计数吻合时跳过该数据集，可用 `seed sync -force -apply` 或 `release -force-seed` 强制重新比对。状态输出包含库内总数、启用数、来源版本、最近同步时间和计数漂移。

## 解析规则

- **海港**。先从 UN/LOCODE 底表解析海港运输功能（`Function[0] == '1'`），再按 `ports.zh-CN.csv` 保留商业白名单。每行校验标准五字码、底表英文名、中文名、类别和出处。无效或重复的白名单行会失败，底表中未入选的海港无需中文对照。同步保留运输方式并刷新中英文与拼音检索键。白名单取中国及港澳台海港、SMDG 码头表、已有行业来源和部分符合状态及运输功能条件的海港等条件的并集。见[完整白名单规则](ports.zh-CN.md)。
- **机场**。先要求有效三字 IATA 代码，再保留全球大型机场、有定期航班的中型机场，以及中国大陆及港澳台的中型机场和有定期航班的小型机场。已关闭机场、直升机场等类型排除。配套中文表必须逐一覆盖筛选结果，并校验 IATA、有效 ICAO、国家或地区、机场英文名及城市英文名。有效 ICAO 不得重复，格式无效的 ICAO 留空。见[商业范围与字段说明](airports.zh-CN.md)。
- **船公司**。SMDG 三位代码写入 `scac_code` 字段。配套中文表须按代码和英文身份完整覆盖。系统根据项目映射补充航运联盟和箱号前缀。见[船公司映射规则](shipping-lines.zh-CN.md)。
- **航司**。OpenFlights 底表仅保留活跃、IATA 代码有效且国家可映射的记录。项目重点航司字典另行补入中文、AWB 前缀和全货机属性。中文表须配对全部解析结果。见[航司解析与身份规则](airlines.zh-CN.md)。
- **行政区划**。默认读取离线 JSON，按 12 位编码组织省、市、区县。刷新归档时可显式联网抓取。见[区划快照维护](china-regions.md)。

## 更新归档

更新前核对来源版本和许可。底表与配套中文表一同校验，按代码核对新增、撤销和更名。归档文件改名时，同步更新 `embed.go` 与 CLI 默认文件名。使用 `-seeds-dir` 可整目录切换外部快照，选中单个数据集时也可用 `-source`、`-chinese-source` 或 `-release` 覆盖。

```bash
# 先预览新港口底表和与其配套的中文白名单，再决定是否加 -apply
go -C server run ./cmd/roncin-ctl seed sync -only ports \
  -source /path/to/loc252csv.zip -chinese-source /path/to/ports.zh-CN.csv -release 2025-2

# 联网刷新行政区划 JSON，省略 -apply 只更新快照
go -C server run ./cmd/roncin-ctl seed sync -only regions -fetch-regions -write-regions-snapshot
```

区划快照写到 `-seeds-dir` 指定的目录，省略时探测 `seeds/` 或 `server/seeds/`。快照审阅后重新构建，生产运行 `./roncin-ctl release` 并核对 `./roncin-ctl status`。
