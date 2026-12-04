# 机场中文对照数据编制说明

修订日期为 2026-12-04，初版编制日期为 2026-11-16。配套底表为仓库
`airports.csv`，来自本地已归档的
OurAirports 2026-10-27 快照，原缓存文件名为
`ourairports-airports-2026-10-27-3c27fedb907e.csv`。

## 覆盖范围与身份

本表覆盖归档中符合商业筛选口径的 **3,320** 个机场，按三字 IATA 代码升序排列，
中文覆盖率 **100%**。保留有效三字 IATA 代码且符合以下任一条件的记录。

1. `type` 为 `large_airport`。
2. `type` 为 `medium_airport`，且 `scheduled_service` 为 `yes`。
3. `iso_country` 属于 `CN`、`HK`、`MO`、`TW`，且类型为 `medium_airport`，或类型为
   `small_airport` 且 `scheduled_service` 为 `yes`。

`closed`、直升机场、水上飞机基地及不符合上述条件的中小机场均排除。原商业范围筛选从
9,053 个 IATA 地点中筛去 5,733 个。本轮沿用该范围，表头、行序及前五列机场英文身份
与修订前逐字一致。

| 字段 | 含义 |
| --- | --- |
| `iata_code` | 当前底表解析后的 IATA 三字码，一码一行 |
| `icao_code` | 底表解析得到的有效 ICAO；无有效四字码时为空 |
| `country_code` | 底表国家或地区码，用于防止同名、旧码复用串名 |
| `name_en` | 与当前底表逐字对应的机场英文身份 |
| `city_name_en` | 与当前底表对应的城市英文身份；原始为空时保持空 |
| `name_zh` | 已有中文名称或本次编制的中文翻译、音译 |
| `name_kind` | `existing` 为采纳已有中文名，含仅统一标点的记录；`translated` 为据身份编制或实质修订的中文名 |
| `source_ref` | 采纳中文名的来源链接或译写依据，原 Wikidata 候选作为身份追溯线索 |

本版 **1,720** 条 `existing`、**1,600** 条 `translated`。本轮逐条复核原有
**2,572** 条 `existing` 和 **748** 条 `translated`，覆盖 **234** 个国家及地区码。
共修订 **1,338** 行，其中 **1,329** 行改动中文名，**9** 行仅更新来源或类别。
按修订前的类别计，修改了 **1,023** 条 `existing` 和 **315** 条 `translated`。
城市英文列用于核对机场身份，同步继续保留管理员维护的中文城市名称。

## 来源与编制方式

- [OurAirports 数据下载](https://ourairports.com/data/)及其
  [官方机场 CSV](https://davidmegginson.github.io/ourairports-data/airports.csv)
  提供原始代码、英文名称、国别、地点和机场类型。OurAirports 明确将数据置于公有领域。
  本仓库固定归档版本，日常同步不重新下载。
- [Wikidata](https://www.wikidata.org/) 提供已有中文标签；按 IATA（P238）、ICAO
  （P239）、国家码（P17/P297）及英文名称核对。ICAO 不同、国家不符、同码旧身份等
  候选不直接套用。结构化数据采用
  [CC0](https://www.wikidata.org/wiki/Wikidata:Licensing)，逐行保留实体链接。
- 上一版中文标签优先使用 `zh-cn`、`zh-hans`；其他中文标签通过
  [OpenCC](https://github.com/BYVoid/OpenCC) 转为简体。仅有英文专名加“机场”的标签
  不算完整中文来源，改为编制译名。
- 长尾名称由 [Argos Translate](https://github.com/argosopentech/argos-translate)
  的 en→zh 1.9 离线模型辅助生成，结合原始英文和设施类型整理。模型来自
  [Argos 官方模型仓库](https://data.argosopentech.com/argospm/v1/translate-en_zh-1_9.argosmodel)，
  其 OPUS-MT 衍生模型由 Jörg Tiedemann、Santhosh Thottingal 等提供，模型包署名为
  CC BY 4.0，参见 [OPUS-MT](https://github.com/Helsinki-NLP/Opus-MT) 及同仓库
  [航空公司编制说明](./airlines.zh-CN.md) 的模型署名、许可与包摘要。模型、Python 库与采集缓存均不是
  同步命令的运行依赖，也不提交到仓库。

## 2026-12-04 全量精审

- 按国家或地区分批，用 IATA、ICAO、英文机场名和服务城市复核身份。中国大陆运输机场
  优先采用民航局名录全称，港澳台及境外常用航点优先核对机场、航司和中国大陆民航及
  领事资料的中文用名。[民航局运输机场名录](https://www.caac.gov.cn/GYMH/MHGK/MYJC/)，
  [2025 年运输机场生产统计公报](https://www.caac.gov.cn/XXGK/XXGK/TJSJ/202602/t20260226_230119.html)
- 外国专名优先用中国大陆的通行译名，按《世界地名翻译大辞典》和新华社译名用字的
  口径处理异译。能够查到大陆用名的地名优先采用已见用名，长尾项目在全量审阅中
  按原语言地名、人名和设施身份译写。精审覆盖全表，长尾条目仍可能是编制译名，
  其 `source_ref` 标明本轮译写依据。[《世界地名翻译大辞典》馆藏](https://opac.uibe.edu.cn/opac/book/4ec64c36075888fed81a4a4bafbbc4e5)，
  [《外语地名汉字译写导则》国家标准](https://std.samr.gov.cn/gb/search/gbDetailed?id=%2Ban%2BuLNSobY%3D&mode=p)，
  [新华社尚勒乌尔法用例](https://www.news.cn/20260512/7f65b1db42bc45bc9290bf0ffb888a49/c.html)
- 确认设施类型后使用“地区机场”“市立机场”“县机场”“国际机场”或“空军基地”等通名，
  军民合用设施有明确民用名称时采用该名称。全表使用简体中文，人名译写用间隔号“·”，
  双地名需要分隔时用“—”，确有需要时用全角括号消歧。
- 旧标签只提供城市、指向错误实体、沿用过时称谓或把专名按普通词机器直译时，
  按底表的机场身份补足或重译。实质改名有可核验中文来源的记为 `existing`，
  以原语言编制、补足或修订的记为 `translated`。保留十条核心机场测试基准。

| IATA | 修订前 | 修订后 |
| --- | --- | --- |
| INU | 诺鲁国际机场 | 瑙鲁国际机场 |
| NSN | 尼尔森机场 (纽西兰) | 尼尔森机场（新西兰） |
| TZA | 贝里斯市-市政 | 伯利兹市巴里·鲍恩爵士市立机场 |
| SOU | 南安普敦机场 | 南安普顿机场 |
| TDD | 千里达机场 | 特立尼达豪尔赫·恩里奇·阿劳斯机场 |
| GNY | 尚勒乌尔法GAP机场 | 尚勒乌尔法东南安纳托利亚机场 |
| JMU | 佳木斯东郊机场 | 佳木斯松江国际机场 |
| LED | 列宁格勒普尔科沃机场 | 圣彼得堡普尔科沃机场 |
| HKT | 布吉国际机场 | 普吉国际机场 |
| QOW | 马拉维航空 | 奥韦里萨姆·姆巴奎国际货运机场 |
| CLL | 复活节木机场 | 伊斯特伍德机场 |
| WLS | 师傅 师傅机场 | 瓦利斯岛希希福机场 |

## 编制中的身份与语义处理

- `PVG`、`SHA`、`PEK`、`PKX`、`CAN` 等保留真实城市及机场专名；`LAX`、`JFK`、
  `LHR`、`NRT`、`HND`、`ICN` 等常用机场单独核对，避免丢失人名、地名或主机场区别。
- 机场三字码可能被历史实体复用。编制时按底表核对真实设施，例如 `HAE` 在本快照指向
  `Lava Falls Heliport`，按类型排除。
- `Airfield/Field` 按机场语境翻译，军民合用机场按原始设施身份命名。
- 地名、人名中的普通词不应机械按日常词义翻译；原文简称、旧名、纪念人物及设施区分
  信息结合原始名称整理。中国和东亚机场优先采用可核对的汉字名称，未找到完整中文
  来源的项目保守标为 `translated`。
- 不用“英文原名 + 机场”“三字码 + 机场”“未知机场”等占位方式补齐覆盖率。

## 同步与维护

默认预览使用 `roncin-ctl` 内嵌的快照。更新底表及中文对照后重新构建并交付，生产用 `./roncin-ctl release` 同步。

```bash
# 仓库根目录：离线核对商业筛选结果与中文集合，不写库
go -C server run ./cmd/roncin-ctl seed sync -only airports

# 配置 DATABASE_SOURCE 后显式写入
go -C server run ./cmd/roncin-ctl seed sync -only airports -apply

# 自定义配套快照：先预览，确认后加 -apply
go -C server run ./cmd/roncin-ctl seed sync -only airports -source /path/to/airports.csv -chinese-source /path/to/airports.zh-CN.csv -release 2026-11-16
```

默认读取仓库两份配套文件；自定义 `-source` 未指定中文路径时，读取底表同目录的
`airports.zh-CN.csv`。自定义底表未指定 `-release` 时以底表摘要作为稳定版本。
预览完整校验两份源文件。写入时提供 `DATABASE_SOURCE` 并显式指定 `-apply`，由存储层核对同码冲突。

中文 CSV 必须是 UTF-8，表头固定。它与筛选后的机场集合逐条匹配。漏行、多余行、
重复、代码或国别错误、英文身份不符、空名、超长名、占位名、非法类别或空来源均在写库前失败。
升级快照时根据筛选结果同步维护中文表的新增、撤销和更名。

底表 SHA-256：`3c27fedb907e02dedd0c1df7fd223cc31f847fce5f15eb722d871db480041299`。
中文 CSV 使用 LF 换行，SHA-256 为 `277909f936a8bf2cb103365a02ae0f9d0463d5e7b3d63087352441f139d018f0`。
命令同时打印底表、中文表各自的摘要；落库 `source_hash` 为
`SHA256("ourairports-zh-v1\n" + 底表摘要 + "\n" + 中文表摘要 + "\n")`，仅修订中文也会
改变联合指纹。已有 ID、订单引用与中文城市保持原状态；同来源更新显式写入机场中文名，
刷新拼音与首字母检索键。存储层会自动将本次商业筛选结果中缺失的旧同源机场设为
`enabled=false`，保留数据库记录和既有订单引用。

## 验证入口

- 本轮机场定向测试、seed 包全量测试、seed 包 `go vet` 与 `git diff --check` 均通过。
- `env -u DATABASE_SOURCE go -C server run ./cmd/roncin-ctl seed sync -only airports`
  离线预览通过，输出中文覆盖 **3,320/3,320**，已有 **1,720** 条，编制 **1,600** 条，
  联合 SHA-256 为 `db1e09e9365dc9dab3157ded75a0a05fba4643f276ad6fdde26ac9c0b1e86638`。
- 脚本逐行比较修订前后的 CSV 表头、前五列原始字节及 IATA 行序，并确认类别合法、
  中文名和来源非空、十条核心译名与测试断言一致。
- `cmd/roncin-ctl/internal/seed` 的机场测试核对商业筛选、3,320 个机场的身份和中文全覆盖，
  验证漏行、多行、重复、错版、错国别、英文城市错配、非法中文、类别及来源错误。
- 指纹测试核对底表与中文表任一变化都会改变联合摘要；离线预览及自定义配对路径测试
  验证无数据库连接也可验源，显式写入缺配置时拒绝执行。
- 数据层真实 PostgreSQL 专项验证由 `TestAirReferenceChineseSyncPostgres` 执行，覆盖
  旧行补中文、已存在检索键更新、中文/全拼/首字母查询、ID 和订单引用、重复同步、
  来源冲突及整批失败回滚；真实库测试跳过不计为通过。
