# 港口中文对照数据编制说明

编制日期：2026-10-27。配套底表：`loc251csv.zip`（UN/LOCODE 2025-1）。

## 覆盖与字段

`ports.zh-CN.csv` 按标准五字码排序，包含当前解析口径的全部 **17,524** 个海港，覆盖 **232** 个国家/地区，中文覆盖率 **100%**。不增加旧行业代码、不合并同城港区，也不更改官方英文身份。

| 字段 | 含义 |
| --- | --- |
| `un_locode` | 当前 ZIP 解析后的标准代码，一码一行 |
| `name_en` | 与 ZIP 逐字一致的原始名称，用于防止错版或错配 |
| `name_zh` | 已有中文地名或本次编制的中文翻译、音译 |
| `name_kind` | `existing` 表示可追溯的已有名称；`translated` 表示本次编制或修订 |
| `source_ref` | 实体链接、字典出处或译名编制依据 |

本版有 **7,357** 条 `existing`、**10,167** 条 `translated`。`existing` 说明有中文来源，不承诺该来源是官方海港中文标准；`translated` 不代表错误或仅适用于冷门地点，未逐条取得可引用中文来源的熟悉地名也保守归入此类。

## 来源与编制方式

| 来源 | 本版已有名称条数 | 使用方式与署名 |
| --- | ---: | --- |
| [Wikidata](https://www.wikidata.org/) | 4,005 | 按 P1937 UN/LOCODE 关联，核对英文名称；转写或别名差异结合国家、别名或坐标确认。逐行注明实体 URL。结构化数据采用 [CC0](https://www.wikidata.org/wiki/Wikidata:Licensing)。 |
| [GeoNames](https://download.geonames.org/export/dump/) | 2,139 | 使用 cities500 及 CN/JP/KR/TW/HK/MO 地名，按同国家、英文名称、行政区及可用坐标消歧，选取汉字地名。逐行保留 GeoNames ID/URL；资料采用 [CC BY 4.0](https://www.geonames.org/export/)。中文繁体及日本汉字异体经整理，部分用字修订归入 `translated`。 |
| [Forwarderkit 港口字典](https://forwarderkit.com/data/locodes.json) | 1,103 | 同码、同国家且英文身份一致时补充中文地名事实；来源元数据注明 bmcx 港口资料与其航线库。逐行保留出处。该站未标明统一开放许可证，本表不将其完整数据集或元数据打包，也不将这些名称描述为官方。 |
| [横滨市国内港口代码表（2025-04）](https://www.city.yokohama.lg.jp/city-info/yokohamashi/yokohamako/kkihon/tokei/link.files/07_DomesticPortCodes2025-04.pdf) | 107 | 对现有日文汉字地名候选按同码、所属县及假名读音核对，纠正误汉字、湾名或行政地名代替港名；不覆盖跨县、合并港、更名与读音不符项。 |
| 科考站地名资料 | 3 | 长城、中山站的中文资料，以及日本国立极地研究所“昭和基地”的汉字原名，逐行保留公开科研资料链接。 |
| 本次编制 | 10,167 | 结合原始名称、当地地名和港区信息翻译或音译；部分候选由 [Argos Translate en→zh 1.9](https://github.com/argosopentech/argospm-index) 离线模型生成，再按国家分批审阅与修订。对应 OPUS-MT 模型由 Jörg Tiedemann、Santhosh Thottingal 等提供，模型包署名 CC BY 4.0；参见 [OPUS-MT](https://github.com/Helsinki-NLP/Opus-MT)。模型、Python 依赖和采集缓存不属于同步运行依赖。 |

名称编制由模型辅助完成，未声称已由当地港务机构或业务专家逐条审定。审阅重点包括中国与日本汉字地名、常用港、普通词误译、跨国同名、港区/码头/岛屿/海湾等区分信息；不能将长尾译名都视为行业通行译法。后续业务修订直接维护本表并保留依据。

## 清洗决策与异常记录

- 海管家原调查样本按来源 ID 去重后为 142 条，其中 14 条中文位置没有汉字、7 条代码格式不符合本项目标准；50 个同码中文候选只作参考，不整体导入。空查询 100 条无总数，不能作为全量字典。
- 海管家 `MYPKE` 同时出现巴生、西港、南港等记录；爱尔兰 `VALENTIA` 与西班牙 `VALENCIA` 的中文搜索也有混淆。最终按底表代码、国家、英文身份判定，禁止按中文模糊合并。
- 上海 `CNSHG/CNSGH`、宁波 `CNNBO/CNNBG`、青岛 `CNQDG/CNQIN`、深圳 `CNSNZ/CNSZP` 按现有底表独立保留。`CNSHA/CNNGB/CNTAO/CNSZX` 等参考字典代码没有自动补入本版海港集合。
- Wikidata 一码多实体需要消歧；GeoNames 同名地点需结合行政区及坐标。不同来源的同义译法优先采用可核对到明确实体的来源；无法确定时保守编译并标注，不凭英文同名跨国传播中文结论。
- `Terminal/Wharf/Jetty` 按码头语义处理，避免译为航站楼或终点站；岛、湾、海角、南北及城市/港区区分保留。`B12`、`UTC1/UTC3`、`A/B` 等真实设施标识保留，不改成另一套编号。
- 南极条目按原名称的科考站、基地等语义命名，不一律追加“港”。底表的海港功能筛选口径本次不变，部分地点仍可能包含机场、内河设施或科考站功能。
- 日本官方表复核将 `JPUCN` 从来源候选的“内海湾”纠正为港名“内海”，并校正御崎、轻野等汉字；`JPAOM` 的官方表青森与本底表 Omi/新潟身份不一致，`JPSCH` 的新版更名及部分合并港也不自动套用，保留本版英文身份对应译名。
- `ES8TC` 的底表英文确实为 `Rejected`：中文保留音译及“原文意为已拒绝”的异常说明，没有伪造正常城市名。`CNLIJ` 的 `Lijiang/SD` 存在地理与用字疑点，暂以编译名“利江”保留并在来源说明中标记；`CNJMU` 原英文 `Jimusi` 的拼写疑点保留，中文编译为“佳木斯”。这些条目未改变代码、国家或英文。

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

日常同步只读取 ZIP 与 CSV，不联网获取字典或调用翻译。预览校验代码集合、英文身份、中文有效性、类别和来源。应用时由存储层检查数据库冲突。新增及同来源更新都写入中文并刷新全拼、首字母检索；重复同步保留记录 ID，`dev-seed` 记录可被官方来源接管，其他来源同码冲突明确失败。

升级官方发布包时同步处理中文表的新增、撤销及英文更名；仅替换 ZIP 会因不配套而报错。已有名称修订不需要 Schema 迁移或前端生成。ZIP 和 CSV 摘要分别打印，`source_hash` 为两个摘要的固定格式联合指纹，中文修订也能追溯。

## 本版验证

- 代码集合、排序、唯一性、原始英文身份与完整中文覆盖通过配套文件测试；包含缺行、多行、重复、身份不符、空名/原文占位、非法类别/来源的失败矩阵。
- 独立 PostgreSQL 经正式 SQL 迁移后首次实际导入 17,524 条，第二次新增 0 条、更新 17,524 条；数据库中代码、中英文与 CSV 逐条一致，所有记录启用且检索键非空。
- 专项真实数据库测试验证旧行补中文、非空英文检索键刷新、代码/中英文/全拼/首字母查询、ID 与订单引用保持、来源冲突及整批失败回滚。
- 验证仅操作一次性测试库，本次未对开发业务库或生产库执行 apply。
