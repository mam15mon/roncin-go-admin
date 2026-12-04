# 港口中文对照数据编制说明

编制日期：2026-10-27。配套底表：`loc251csv.zip`（UN/LOCODE 2025-1）。

## 覆盖与字段

`ports.zh-CN.csv` 是经策展的全球商业海运港口白名单和中文对照表，按标准五字码排序。
UN/LOCODE 2025-1 提供 17,524 个有效海港身份，海港的功能字符串首位为 `1`。
白名单从中保留 **4,246** 个港口，覆盖 **200** 个国家或地区，中文覆盖率 **100%**。

白名单取以下条件的并集，所有入选代码均须属于官方海港底表。

1. 国家或地区代码为 `CN`、`HK`、`MO`、`TW` 的全部海港。
2. [SMDG 码头表](./SMDG-Terminal-Code-List-v20260609.xlsx) 全部工作表中的独立代码，
   以及说明页明确列出的 UN/LOCODE。机构名、地名和说明中的普通单词不作为代码。
3. 原中文表 `source_ref` 含 `forwarderkit` 或 `yokohama` 的海港。
4. 状态为 `AA`、`AI`、`AF`、`AC` 或 `AS`，且功能字符串去掉 `-` 后至少三位、
   含空港功能 `4` 或含内陆多式联运场站功能 `6` 的海港。
5. 越南吉莱 `VNCLI` 和越南盖梅 `VNCMT`。

裁剪后保留原 CSV 中对应行的中英文名、名称类别和来源。

| 字段 | 含义 |
| --- | --- |
| `un_locode` | 当前 ZIP 解析后的标准代码，一码一行 |
| `name_en` | 与 ZIP 逐字一致的原始名称，用于防止错版或错配 |
| `name_zh` | 已有中文地名或本次编制的中文翻译、音译 |
| `name_kind` | `existing` 表示可追溯的已有名称；`translated` 表示本次编制或修订 |
| `source_ref` | 实体链接、字典出处或译名编制依据 |

本版有 **3,319** 条 `existing`、**927** 条 `translated`。`existing` 表示有可追溯的中文来源，`translated` 包含编制译名及尚未取得可引用中文来源的名称。

## 来源与编制方式

| 来源 | 本版已有名称条数 | 使用方式与署名 |
| --- | ---: | --- |
| [Wikidata](https://www.wikidata.org/) | 1,376 | 按 P1937 UN/LOCODE 关联，核对英文名称；转写或别名差异结合国家、别名或坐标确认。逐行注明实体 URL。结构化数据采用 [CC0](https://www.wikidata.org/wiki/Wikidata:Licensing)。 |
| [GeoNames](https://download.geonames.org/export/dump/) | 733 | 使用 cities500 及 CN/JP/KR/TW/HK/MO 地名，按同国家、英文名称、行政区及可用坐标消歧，选取汉字地名。逐行保留 GeoNames ID/URL；资料采用 [CC BY 4.0](https://www.geonames.org/export/)。中文繁体及日本汉字异体经整理，部分用字修订归入 `translated`。 |
| [Forwarderkit 港口字典](https://forwarderkit.com/data/locodes.json) | 1,103 | 同码、同国家且英文身份一致时补充中文地名事实；来源元数据注明 bmcx 港口资料与其航线库。逐行保留出处。该站未标明统一开放许可证，本表不将其完整数据集或元数据打包，也不将这些名称描述为官方。 |
| [横滨市国内港口代码表（2025-04）](https://www.city.yokohama.lg.jp/city-info/yokohamashi/yokohamako/kkihon/tokei/link.files/07_DomesticPortCodes2025-04.pdf) | 107 | 对现有日文汉字地名候选按同码、所属县及假名读音核对，纠正误汉字、湾名或行政地名代替港名；不覆盖跨县、合并港、更名与读音不符项。 |
| 编制译名 | 927 | 结合原始名称、当地地名和港区信息翻译或音译；部分候选由 [Argos Translate en→zh 1.9](https://github.com/argosopentech/argospm-index) 离线模型生成，再按国家分批审阅与修订。对应 OPUS-MT 模型由 Jörg Tiedemann、Santhosh Thottingal 等提供，模型包署名 CC BY 4.0；参见 [OPUS-MT](https://github.com/Helsinki-NLP/Opus-MT)。模型、Python 依赖和采集缓存不属于同步运行依赖。 |

名称编制由模型辅助完成，未声称已由当地港务机构或业务专家逐条审定。审阅重点包括中国与日本汉字地名、常用港、普通词误译、跨国同名、港区/码头/岛屿/海湾等区分信息；不能将长尾译名都视为行业通行译法。后续业务修订直接维护本表并保留依据。

## 清洗决策与异常记录

- 海管家原调查样本按来源 ID 去重后为 142 条，其中 14 条中文位置没有汉字、7 条代码格式不符合本项目标准；50 个同码中文候选只作参考，不整体导入。空查询 100 条无总数，不能作为全量字典。
- 海管家 `MYPKE` 同时出现巴生、西港、南港等记录；爱尔兰 `VALENTIA` 与西班牙 `VALENCIA` 的中文搜索也有混淆。最终按底表代码、国家、英文身份判定，禁止按中文模糊合并。
- 上海 `CNSHG/CNSGH`、宁波 `CNNBO/CNNBG`、青岛 `CNQDG/CNQIN`、深圳 `CNSNZ/CNSZP` 按现有底表独立保留。`CNNGB`、`CNTAO`、`CNSZX` 在本版分别指宁波、青岛和深圳的机场，功能首位均非 `1`，按底表规则排除。
- Wikidata 一码多实体需要消歧；GeoNames 同名地点需结合行政区及坐标。不同来源的同义译法优先采用可核对到明确实体的来源；无法确定时保守编译并标注，不凭英文同名跨国传播中文结论。
- `Terminal/Wharf/Jetty` 按码头语义处理，避免译为航站楼或终点站；岛、湾、海角、南北及城市/港区区分保留。`B12`、`UTC1/UTC3`、`A/B` 等真实设施标识保留，不改成另一套编号。
- 底表允许同一地点拥有多种功能。白名单仍使用该地点的原始名称和代码。
- 日本官方表复核将 `JPUCN` 从来源候选的“内海湾”纠正为港名“内海”，并校正御崎、轻野等汉字；`JPAOM` 的官方表青森与本底表 Omi/新潟身份不一致，`JPSCH` 的新版更名及部分合并港也不自动套用，保留本版英文身份对应译名。
- `CNLIJ` 的 `Lijiang/SD` 存在地理与用字疑点，暂以编译名“利江”保留并在来源说明中标记。
  `CNJMU` 原英文 `Jimusi` 的拼写疑点保留，中文编译为“佳木斯”。

## 同步与维护

默认预览使用 `roncin-ctl` 内嵌的快照。更新底表及中文对照后重新构建并交付，生产用 `./roncin-ctl release` 同步。

```bash
# 仓库根目录：离线完整校验，不写库
go -C server run ./cmd/roncin-ctl seed sync -only ports

# 配置 DATABASE_SOURCE 后显式写入；根命令本身包含 -apply
pnpm run sync:unlocode

# 自定义配套版本：先预览，确认后加 -apply
go -C server run ./cmd/roncin-ctl seed sync -only ports -source /path/to/loc252csv.zip -chinese-source /path/to/ports.zh-CN.csv -release 2025-2
```

日常同步读取归档 ZIP 与白名单 CSV。预览校验白名单的非空性、代码格式和唯一性、底表海港身份、英文名逐字一致、中文名、类别和来源。通过校验的港口按代码排序进入同步。应用时由存储层检查数据库冲突。新增及同来源更新都写入中文并刷新全拼、首字母检索；重复同步保留记录 ID，`dev-seed` 记录可被官方来源接管，其他来源同码冲突明确失败。白名单限定本次写入范围，数据库中的旧记录需要另行处理。

升级官方发布包时重新核对商业筛选口径。白名单代码已从海港底表移除或英文身份发生变化时，须先更新白名单才能通过校验。ZIP 和 CSV 摘要分别打印，`source_hash` 为两个摘要的固定格式联合指纹，中文修订也能追溯。

## 本版验证

- 配套文件测试完整解析 17,524 个海港身份，白名单保留 4,246 个，过滤 13,278 个，覆盖核心商业港口且没有致命问题。
- 解析测试验证排序、非空白名单、重复或不存在的代码、英文身份不符、无效中文、非法类别及空来源。
- 离线预览测试验证源文件校验早于数据库初始化，显式写入要求数据库配置。
