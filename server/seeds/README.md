# 行业参考主数据（Industry Reference Seeds）

本目录用于归档海运与国际物流核心领域的官方基准数据（行业字典与种子数据）。
标准代码以官方发布包为准；中文增强字段另行归档来源与编制说明，用于在系统初始化或日常运维中一键落库。

---

## 📁 文件清单与官方来源

| 文件名 | 数据领域 | 官方标准组织 | 数据版本 | 官方发布/下载页面 |
|---|---|---|---|---|
| **`loc251csv.zip`** | 全球港口五字码 (UN/LOCODE) | 联合国欧洲经济委员会 (UNECE) | 2025-1 | [UNECE UN/LOCODE Code List](https://unece.org/trade/cefact/unlocode-code-list-country-and-territory) |
| **`ports.zh-CN.csv`** | 17,524 个海港的中文对照 | 已有中文地名与编制译名，逐行注明来源 | 配套 UN/LOCODE 2025-1 | [中文数据编制说明](ports.zh-CN.md) |
| **`SMDG_Liner-codes-list-20260903.xlsx`** | 全球班轮船公司代码表 | 国际船舶规划系统用户协会 (SMDG) | 2026-09-03 | [SMDG Liner Code List](https://smdg.org/documents/smdg-liner-code-list/) |
| **`shipping-lines.zh-CN.csv`** | 360 家船公司完整中文对照 | 已有中文与编译名，逐行注明来源 | 配套 SMDG 2026-09-03 | [中文编制与 seed 说明](shipping-lines.zh-CN.md) |
| **`SMDG-Terminal-Code-List-v20260609.xlsx`** | 全球集装箱码头与泊位代码表（仅归档参考、尚未接入同步） | 国际船舶规划系统用户协会 (SMDG) | 2026-06-09 | [SMDG Terminal Code List](https://smdg.org/documents/smdg-terminal-code-list/) |
| **`shipping-agents.hgj.20261027.json`** | 29 条船代候选字典 | 海管家订单候选快照（非完整行业名录） | 2026-10-27 | [来源与映射说明](shipping-agents.md) |
| **`airlines.dat`** | 全球航空公司主数据 | OpenFlights 数据集 + 项目重点航司字典增强 | OpenFlights | [OpenFlights Airline Database](https://openflights.org/data.html) |
| **`airlines.zh-CN.csv`** | 988 家航司完整中文对照 | 已有中文与编译名，逐行注明来源 | 配套当前 `airlines.dat` 与重点字典 | [航司中文说明](airlines.zh-CN.md) |
| **`airports.csv`** | 全球机场原始快照 | OurAirports | 2026-10-27 归档快照 | [OurAirports 开放数据](https://ourairports.com/data/) |
| **`china-regions.json`** | 3,213 条省、市、区县级行政区划 | 民政部全国行政区划信息查询平台 | `china_geo_names` | [行政区划快照说明](china-regions.md) |
| **`airports.zh-CN.csv`** | 9,053 个有效 IATA 机场的中文对照 | 已有中文与编译名，逐行注明来源 | 与机场快照逐条配对 | [机场中文说明](airports.zh-CN.md) |

---

## 🚀 快速使用指南

`roncin-ctl` 内嵌六类行业快照和 SQL 迁移，可用 `pnpm run build:ctl` 单独构建。
生产只交付 `roncin-server` 和 `roncin-ctl` 两个静态二进制，首次运行 `./roncin-ctl init`，
日常运行 `./roncin-ctl release`，用 `./roncin-ctl status` 体检。CLI 默认读取内嵌快照，
预览与同步可传 `-seeds-dir` 显式选用外部目录。

### 1. 预览、写入与查看状态

在项目根目录执行：

```bash
# 读取归档文件并完整校验，输出各数据集的版本、条数和 SHA-256
go -C server run ./cmd/roncin-ctl seed sync

# 正式迁移后按船代、船公司、海港、航司、机场、行政区划的顺序写入
pnpm run sync:all

# 查看库内总数、启用数、版本、最近同步时间和计数漂移
pnpm run sync:status

# 也可以使用构建好的二进制选择数据集
./server/bin/roncin-ctl seed sync -only shipping-lines,ports -apply
```

`-only` 可选 `shipping-agents`、`shipping-lines`、`ports`（别名 `unlocode`）、
`airlines`、`airports`、`regions`。对应的 `pnpm run sync:*` 脚本已带 `-apply`，
并加载 `.env.local`。直接使用 CLI 时，`status` 和 `sync -apply` 需要
`DATABASE_SOURCE`。预览完整校验源文件，写入时才校验数据库同码来源冲突。

`status` 与 `sync` 使用同一套版本识别和 SHA-256 算法。双文件数据集的联合摘要由
算法版本标记与两个文件的 SHA-256 构成。写入成功时存储层在同一事务登记摘要、版本、
条数和时间。哈希和同源计数吻合时跳过；`-force` 可重新比对、写入差异并替换元数据。

### 2. 指定文件或版本

用 `-only` 选中单个数据集时可用 `-source`、`-chinese-source` 或 `-release` 覆盖路径或版本。
带中文表的数据集默认读取底表同目录的对照文件，自定义底表须确保中文表与其配套。

```bash
# 预览外部 UN/LOCODE 版本，再显式追加 -apply 写入
go -C server run ./cmd/roncin-ctl seed sync -only ports \
  -source /path/to/loc252csv.zip -chinese-source /path/to/ports.zh-CN.csv -release 2025-2

# 联网抓取民政部数据并更新本地 JSON，供审阅和后续离线同步
go -C server run ./cmd/roncin-ctl seed sync -only regions -fetch-regions -write-regions-snapshot
```

行政区划默认读内嵌的 `china-regions.json`。联网抓取会将记录按 12 位编码排序并写入
`-seeds-dir` 指定的位置，未指定时探测当前的 `seeds/` 或 `server/seeds/`。
写出的快照与同次抓取的 SHA-256 一致。若仅刷新快照，省略 `-apply`。

---

## 🛠 数据结构与解析规则说明

### 1. UN/LOCODE 港口数据 (`loc251csv.zip`)
- **筛选口径**：UN/LOCODE 原文件包含 11 万余行全球地点（涵盖内陆点、机场、邮局、铁路站等）。系统脚本仅严格提取具有**海港运输功能（`Function[0] == '1'`）**的有效记录（共 17,524 条），确保业务数据纯净。
- **编码清洗**：兼容 UTF-8 与 Windows-1252 编码，清洗特殊重音符号。
- **关联字段**：自动生成五字码、英文名、国家二字码、运输方式标签（`SEA` 等）及检索关键字（用于前端联想匹配）。
- **中文对照**：同时读取 ZIP 同目录的 `ports.zh-CN.csv`（可用 `-chinese-source` 指定），严格校验完整代码集合和英文身份；已有名称标记 `existing`，编制翻译或音译标记 `translated`，均保留来源说明。中文不是 UNECE 官方译名。
- **更新与追溯**：新增和已有同来源港口都写入中文并刷新全拼、首字母检索；摘要显示 100% 覆盖、类别统计、两个源文件摘要和联合指纹。缺行、错版、重复码或无效中文直接失败，不在运行时翻译。

### 2. SMDG 船公司主数据 (`SMDG_Liner-codes-list-20260903.xlsx`)
- **代码映射**：同步器读取 SMDG 表首列三位代码，存入当前模型的 `scac_code` 字段；该字段名不表示同步器另行取得了美国 SCAC 认证。箱号前缀来自项目维护的代码映射，不从独立 BIC 表导入。
- **全量中文补全**：同步命令自动读取配套 `shipping-lines.zh-CN.csv`，覆盖 360 家船司；已有中文与编译名分开标注来源，不宣称全部为官方译名。新建和已有同来源记录都写入中文并刷新全拼、首字母检索键；缺行、身份错配或纯英文中文名明确失败。见[编制与同步说明](shipping-lines.zh-CN.md)。
- **航运联盟标签**：自动打标 Ocean Alliance（海洋联盟）、Gemini Cooperation（双子星）、Premier Alliance（卓越联盟）、MSC 等联盟属性。
- **箱号前缀关联**：级联建立箱号前缀表（如 `MSKU`、`COSU`、`EMCU`），支持订单录入集装箱号时智能推导承运船司。

### 3. 航空公司主数据 (`airlines.dat`)
- **全球基础数据**：复用 OpenFlights 全球航司开放数据集，基础记录须为 `Active=Y`、IATA 二字母/数字代码有效且国家可映射；先按项目字典注入重点航司，因此重点航司不受源文件 `Active=N` 过滤影响。当前归档解析为 988 条，不将其解释为全球实际运营航司总数。
- **主流航司与前缀字典增强**：内置 136 家主流客货运航司（国航 CA、南航 CZ、东航 MU、汉莎 LH、FedEx FX、UPS 5X、Cargolux CV 等）的中文名称、AWB 三位运单前缀（如 999、784、112、023、406、172 等）与全货机属性。
- **全量中文**：`airlines.zh-CN.csv` 为解析后的 988 家航司逐一配对中文名。导入前严格核对代码集合、英文身份、中文有效性、类别与来源；缺行或错版直接报错，不在线补译。`existing` 与 `translated` 区分已有名称和编译名，不将编译名称为官方名称。
- **同步写入**：新建与同来源已有行都写入中文并更新拼音检索键，重复运行保持 ID；中文表与原始文件共同参与 `source_hash`。数据库字段仍允许手工资料不填写中文或 AWB 前缀，不额外更改 Schema。

### 4. 机场主数据 (`airports.csv` + `airports.zh-CN.csv`)
- **固定快照**：默认读取内嵌的 OurAirports 原始快照和配套中文表；日常执行 `pnpm run sync:airports` 无需联网下载或翻译。原始快照保留机场状态与英文名称，闭场记录沿用停用语义。
- **全量中文**：当前解析口径的 9,053 个有效 IATA 机场全部附中文名，按 IATA、ICAO、国家、机场英文名及城市英文身份配对。中文表标注逐行来源与编译类别，错版、缺行或非法中文先于数据库写入失败。
- **三字码索引**：严格校验 IATA 3 字码与 ICAO 4 字码唯一性，支持按中英文及拼音联想检索。
- **同步写入**：已有同来源英文机场会补齐中文并刷新检索键，记录 ID 与既有订单引用保持不变；原始快照与中文 CSV 共同参与源摘要。升级时显式提供配套 `-source` 与 `-chinese-source`，不得只换英文底表。

---

## 🔄 未来官方更新与维护流程

1. **更新版本确认**：
   - 通过上方各来源页面确认实际公告、文件版本及许可，再决定是否更新本仓库快照。
   - 仓库中的文件名与摘要仅证明已归档版本，不表示它是外部最新版本；不依赖固定月份或周期自动替换。
2. **更新替换步骤**：
   - 从上方官方链接下载最新文件。
   - 替换本目录下的对应文件（如将 `loc251csv.zip` 升级为 `loc252csv.zip`）。
   - 如果归档文件名变更，同步更新 `embed.go` 的归档清单和 CLI 的默认文件名。
   - 按新版本解析后的代码和英文名更新完整中文表，核对新增、撤销及英文更名，保持一码一行。
   - 先执行预览命令核对发布包和配套中文表：
     `go -C server run ./cmd/roncin-ctl seed sync -only ports -source /path/to/loc252csv.zip -chinese-source /path/to/ports.zh-CN.csv -release 2025-2`
   - 提交并重新构建交付，生产运行 `./roncin-ctl release` 同步并核对摘要。系统记录源文件 SHA-256，并按同来源代码更新、补缺及停用。`dev-seed` 记录可由官方目录接管，其他来源的同码占用会拒绝写入。


## 船代公共目录

新环境的 `./roncin-ctl init` 会同步船代，也可用 `pnpm run sync:shipping-agents` 单独同步。船代种子只由该离线同步入口写入，SQL 迁移只维护
类型、约束及旧引用检查。单独离线预览可运行
`go -C server run ./cmd/roncin-ctl seed sync -only shipping-agents`，不要求数据库连接。
重复执行按 `(kind,code)` 补缺，不覆盖管理员维护结果，不自动停用现有行。
