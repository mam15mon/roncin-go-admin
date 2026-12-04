# 机场与港口主数据同步

> 本文描述统一运维工具的 `roncin-ctl seed` 命令 的当前行为。文末保留早期验收记录。

机场与海港属于全局公共目录，所有公司消费同一份标准资料，系统工作台按权限维护。
同步命令不再接受 `-org-code`，也不以 `BOOTSTRAP_ORGANIZATION_CODE` 决定目标公司。
公共目录与维护权见[共享主数据契约](../.trellis/spec/server/backend/organization-shared-masterdata.md)。

## 数据源与命令

| 主数据 | 当前数据源及入口 | 中文与维护边界 |
| --- | --- | --- |
| 机场 | OurAirports CSV + 配套中文 CSV，`roncin-ctl seed sync -only airports` | 机场名随配套表更新，保留已维护的中文城市名 |
| 海港 | UNECE UN/LOCODE ZIP + 配套中文 CSV，`roncin-ctl seed sync -only ports` | 只导海港；中文对照必须完整且匹配当前英文身份 |
| 航司 | OpenFlights 归档及配套中文 CSV，`roncin-ctl seed sync -only airlines` | 保留重点航司字典对运单前缀等字段的补充 |
| 船公司 | SMDG 归档及配套中文 CSV，`roncin-ctl seed sync -only shipping-lines` | 代码与英文身份须匹配配套中文表 |

归档版本、授权与中文资料来源见[种子说明](../server/seeds/README.md)、
[港口中文对照](../server/seeds/ports.zh-CN.md)和[船公司对照](../server/seeds/shipping-lines.zh-CN.md)。
这些资料由显式命令同步，不代表后台实时更新或已实现定时作业。

在仓库根目录执行下列命令。已完成迁移且只同步个别数据集时，由环境提供 `DATABASE_SOURCE`。

```bash
# 单独写入机场或海港
go -C server run ./cmd/roncin-ctl seed sync -only airports -apply
go -C server run ./cmd/roncin-ctl seed sync -only ports -apply

# 日常发版执行严格迁移并同步六类行业数据
pnpm run ctl:release
```

CLI 默认预览与校验内嵌快照，可传 `-seeds-dir` 使用外部目录。写入需提供 `DATABASE_SOURCE` 并追加 `-apply`。
在仓库根目录预览并查看记录的同步状态：

```bash
go -C server run ./cmd/roncin-ctl seed sync -only airports,ports

# 预览配套的自定义机场快照
go -C server run ./cmd/roncin-ctl seed sync -only airports \
  -source /path/to/airports.csv -chinese-source /path/to/airports.zh-CN.csv -release 2026-11-16

pnpm run ctl:status
```

## 同步一致性

- 机场以 `iata_code`、港口以 `un_locode` 全局匹配，不包含公司唯一键。
- 本地源文件校验成功后才连接数据库。写事务内校验同码来源冲突并按差异批量处理。
- 缺失的同来源记录停用，`dev-seed` 记录可由官方来源接管，其他来源同码冲突会拒绝写入。
- 同步元数据记录来源、版本、联合哈希、同源条数和最近同步时间。哈希及条数吻合时跳过，
  用 `-force` 可重新比对。下载及解析在 CLI 完成，批量写入与元数据由存储层同事务处理。

## 机场规则

默认从内嵌资源读取 `airports.csv` 和 `airports.zh-CN.csv`。自定义 `-source`
时默认使用同目录的中文表，也可显式传 `-chinese-source`。自定义底表未指定
`-release` 时使用底表摘要。

| OurAirports 列 | Airport 字段与校验 |
| --- | --- |
| `iata_code` | 大写化，须匹配三个英文字母；无合法 IATA 不导入 |
| `gps_code` | 仅四位字母数字写入 `icao_code`，不使用 `local_code` 替代 |
| `name`、`municipality` | 对应英文机场名、城市名 |
| `iso_country` | 大写两位国家码 |
| `type` | `closed` 为停用，其他为启用 |

同一 IATA 或有效 ICAO 多行冲突时拒绝写入。中文 CSV 核对 IATA、ICAO、国家、英文机场名与英文城市名，
并提供同步使用的中文机场名。

## 海港规则

CLI 参数为 `-apply`、`-source`、`-chinese-source`、`-release`：

- 默认读取内嵌的 `loc251csv.zip` 归档包和配套的 `ports.zh-CN.csv`。
- ZIP 发布版本优先从分片文件名前缀识别；无法识别时必须显式提供 `-release`。
- 更换 ZIP 时同时提供匹配的中文对照，不能沿用错版 CSV，也不联网临时补译。
- 中文 CSV 的代码集合必须与当前海港集合完全一致，逐条核对英文身份、合法中文名、
  名称类别和来源；任一缺失、重复或不匹配均失败。`source_hash` 包含 ZIP 与中文 CSV 的摘要。
- 预览模式完整校验源文件，写入模式还会校验数据库冲突。

数据库迁移完成后，提供 `DATABASE_SOURCE`，执行以下命令写入其他版本：

```bash
go -C server run ./cmd/roncin-ctl seed sync -only ports -apply -source /path/to/release.zip \
  -chinese-source /path/to/ports.zh-CN.csv -release 2025-2
```

解析 ZIP 要求 `UNLOCODE CodeListPart1/2/3.csv` 三个分片齐全，可识别目录及版本前缀，
支持 UTF-8 与 cp1252。只有 Function 首位为 `1` 才进入海港目录：

| 行或字段 | 当前处理 |
| --- | --- |
| Location 空且 Name 以 `.` 开头 | 国家标题，跳过 |
| Change Indicator 为 `=` | 别名行，跳过 |
| 同码变更候选 | 按 `#`、`+`、`\|`、空的明确优先级选择，同优先级重复阻止写入 |
| Country 或 Location 空 | 跳过并计数 |
| `un_locode` | 国家 + 地点，共 5 位大写标准码 |
| `name_en`、`name_zh` | 官方 Name 与配套中文对照，写入时均更新 |
| `transport_modes` | 当前映射 SEA、RAIL、ROAD |
| Status 为 `XX` | 保留记录但停用 |

## 验证与限制

解析、冲突拒绝和同步规则由 CLI 与 data 层相关测试覆盖；真实数据验收仍须在专用环境
分别记录源文件版本、摘要、预览、新增/更新/停用数量、重复执行与中文维护结果。
未配置真实库而跳过测试不能计作通过。

状态只保留各数据集最近一次同步记录。UN/LOCODE 的别名、去变音名、坐标，
以及 Function 位置 4—7 和 B 尚未作为独立字段导入。

## 历史实施记录

2026-08-23 的原始验收记录：向当时 HQ 组织写入 9,054 条机场与 17,524 条海港，
海港重复执行新增为 0。这些数量与组织归属仅反映当时版本，不是当前库存统计或当前
组织级同步契约。其后的公共目录迁移、港口完整中文对照、航司和船公司同步均以当前
实现及上文说明为准；本次文档核查没有重跑这些写入。
