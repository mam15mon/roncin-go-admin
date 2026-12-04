# 航空公司中文对照数据编制说明

初版编制日期为 2026-11-16，本版修订于 2026-12-04。配套底表为仓库当前 `airlines.dat` 与
`server/cmd/roncin-ctl/internal/seed/airlines_dict.go` 的重点航司补充规则。

## 覆盖与身份

`airlines.zh-CN.csv` 按 IATA 代码排序，逐条覆盖当前解析结果 **988** 条，
中文覆盖率 **100%**。其中 **402** 条 `existing`、**586** 条 `translated`。
本表只补中文名称，不修改代码、英文名称、国家、运单前缀或启停判定。

| 字段 | 含义 |
| --- | --- |
| `iata_code` | 当前解析后的二字母/数字代码，一码一行 |
| `name_en` | 与解析后的英文名称逐字一致，防止代码重用造成身份错配 |
| `name_zh` | 有来源的已有中文名称，或按英文品牌、地名编制的意译、音译 |
| `name_kind` | `existing` 表示采用项目词典或已有公开中文用法，`translated` 表示依据底表身份编译的中文名 |
| `source_ref` | 既有字典路径、Wikidata 实体链接或编制依据 |

988 是本仓库归档和现有筛选规则的结果，不是全球正在运营航司的数量。
OpenFlights 中既有历史航司、虚拟航司，也有铁路、分销服务等带 IATA 代码的实体；
`Active=Y` 不能证明其在编制日仍在经营。本次保留原始档案边界，未按当前代码
持有人替换历史英文身份，也未把同名或同代码的其他实体合并进来。

## 来源与编制方法

| 来源 | 条数 | 采用方式 |
| --- | ---: | --- |
| 项目重点航司中文词典 | 136 | 与 `server/cmd/roncin-ctl/internal/seed/airlines_dict.go` 一致。 |
| [Wikidata](https://www.wikidata.org/) | 232 | 保留与归档英文身份一致且本轮沿用的中文标签与实体链接。结构化数据按 [CC0](https://www.wikidata.org/wiki/Wikidata:Licensing) 发布。 |
| 本轮补录的公开中文依据 | 34 | 使用航司中文资料、中国民航局档案、驻外使领馆及商务部国别资料、中国商飞《全球航空公司概览》和空运行业资料。每条记录注明依据。 |
| 初版沿用的编译名 | 382 | 初版候选来自 [Argos Translate en→zh 1.9](https://github.com/argosopentech/argospm-index)，本轮按归档英文身份复核后沿用。 |
| 本轮修订的编译名 | 204 | 按英文品牌、底表国别、历史名称、别名或承运人类别修订，并记录相应依据。 |

本轮按 IATA 代码顺序逐条复核第 1 至 988 条，覆盖初版全部 537 条编译名及
451 条已有中文名。共修订 **239** 条，其中 **236** 条改名，**3** 条补充依据。
先按代码和英文名核实归档身份，对疑点结合原档的国别、ICAO、呼号和别名辨认主体。
能够确认大陆民航、空运货代或航司中文用名时优先采用。其余条目按品牌和大陆
地名整理，长尾编译名可能仍有其他可用译法。历史品牌按底表名称所指时期处理。

| IATA | 修订前 | 修订后 | 依据 |
| --- | --- | --- | --- |
| `8U` | 非洲航空 | 泛非航空 | [中国民航局利比亚航空档案](https://www.caac.gov.cn/dev/gjhzs/YWLJ/ZGMHDFHZPT/GBZC/FZHKJC/LBY/) |
| `8J` | 为你喷气航空 | 摩洛哥Jet4you航空 | [中国民航局摩洛哥航空档案](https://app.caac.gov.cn/dev/gjhzs/YWLJ/ZGMHDFHZPT/GBZC/FZHKJC/MLG/) |
| `2P` | 菲律宾飞鹰航空 | 菲鹰航空 | [中国商飞历史航司手册](https://www.comac.cc/include/yzzd.pdf#page=129) |
| `J2` | 亚塞拜然航空 | 阿塞拜疆航空 | [中国商飞历史航司手册](https://www.comac.cc/include/oz.pdf#page=15) |
| `EQ` | 厄瓜多航空 | 厄瓜多尔塔梅航空 | 按归档 TAME 品牌音译，与 Equair 区分 |
| `NQ` | 日本航空运输 | 全日空旗下AirJapan航空 | [全日空中文运航说明](https://www.ana.co.jp/zh/cn/guide/air-japan/) |
| `OH` | 商务航空 | 柯麦尔航空 | [中国商飞历史航司手册](https://www.comac.cc/include/bmz.pdf#page=51) |
| `MB` | 埃姆恩吉航空 | 土耳其麦纳古航空 | [飞驼空运跟踪承运人目录](https://doc.freightower.com/7112150m0) |
| `PI` | 皮埃蒙特航空（一九四八至一九八九年） | 皮埃蒙特航空 | 英文档案继续保留历史年份 |

原有 37 组重名均经对照。本版有 9 组重名，涉及同品牌归档代码、同主体历史记录
或英文别名，包括途易飞、萨隆、布克布斯、春秋、飞马、仰光、中国联合、莫桑比克
和酷航。易捷瑞士、托马斯库克比利时和美国地平线航空等独立承运人按归档身份区分。
`D7` 的项目词典名为「全亚洲航空」，归档测试要求两处一致。该行来源同时记录
航司官网用名「亚洲航空（长途）」。[AirAsia X 简体中文官网](https://www.airasia.com/aa/aax/zh/cn/travelvoucher.html)

`L`、`N1`、`Zz`、`88` 等短名按归档保留对应读音或字面意义。德国铁路和
阿巴克斯分销系统按实际主体类型展示。`All America`、`Regionalia` 等中文名称
表达归档品牌及地区含义，归档本身无法证实这些条目的承运人资质。

模型来自 [Argos 官方模型存储](https://data.argosopentech.com/argospm/v1/translate-en_zh-1_9.argosmodel)，
包 SHA-256 为 `433e7c4f034d87fbe2353161e05f18646d7999452f801a4e1f0378522b9850ab`。
对应 OPUS-MT 模型由 Jörg Tiedemann、Santhosh Thottingal 等提供，包内声明
原模型采用 CC BY 4.0；参见 [OPUS-MT](https://github.com/Helsinki-NLP/Opus-MT)。
模型、Python 包、联网采集及翻译缓存仅用于本次编制，不属于项目运行时依赖。

## 归档摘要

- `airlines.dat` SHA-256：`39be1a432e8b04ebc12860c29281c974a9cb52169c82b2456a835d66ab1548a1`。
- 本版中文 CSV SHA-256：`9e88ebcec7af832fe694ad27c0f8922dee91e5703ad44f6564e4a94668bbbc70`。
- 同步摘要分别打印两个文件哈希，并按 `airlines-zh-v1\n<底表哈希>\n<中文表哈希>\n`
  生成 `source_hash`，仅修订中文也可追溯。

## 同步与维护

默认预览使用 `roncin-ctl` 内嵌的快照。更新底表及中文对照后重新构建并交付，生产用 `./roncin-ctl release` 同步。

```bash
# 仓库根目录：读取固定归档，完整离线校验，不写库
go -C server run ./cmd/roncin-ctl seed sync -only airlines

# 配置 DATABASE_SOURCE 后显式写入
go -C server run ./cmd/roncin-ctl seed sync -only airlines -apply

# 自定义版本须同时提供其完整中文对照；先预览，再显式 -apply
go -C server run ./cmd/roncin-ctl seed sync -only airlines -source /path/to/airlines.dat -chinese-source /path/to/airlines.zh-CN.csv
```

日常同步只读取归档与 CSV，不联网抓中文或运行翻译。默认归档缺失会直接报错，
不使用旧缓存或自动下载另一版本；仅显式 `-source URL` 才会下载，并须同时显式
指定配套 `-chinese-source`。换版或修改重点词典后，须按解析集合处理中文表的
新增、撤销和英文更名；不能只替换英文底表。

写库前严格校验表头、UTF-8、代码格式与唯一性、集合覆盖、英文身份、有效中文、
类别和来源。缺行、多行、错版、英文加“航空公司”占位等均明确失败，禁止在线
补译或静默跳过。预览仅校验源文件，`-apply` 连接数据库并在写入时核对同码来源冲突。
同步新建与同来源更新都写入中文并刷新全拼、首字母检索键，
重复运行保留 ID，既有单据引用不变。

## 验证

- 全量归档测试核对 988 条一一配对、完整有效中文，并保证 136 条重点航司名称不变。
- 失败矩阵验证缺行、多行、重复、英文错配、非法代码、空名、纯英文与通用词占位、
  超长/首尾空白、错误类别/来源、编码/表头/列数错误。
- 验证任一文件变化均改变联合摘要，错误配套先于数据库初始化失败，无库可完成
  离线预览；默认缺档拒绝旧缓存与自动下载，显式远程源要求配套中文表。
- 本轮运行航司定向测试和整个种子包测试，未执行数据库写入。
- 初版曾在正式迁移的独立 PostgreSQL Schema 首次新增 988 条，第二次新增 0 条、
  更新 988 条；全量代码、中英文名与 CSV 逐条一致，记录 ID 稳定，中文及检索键均非空。
