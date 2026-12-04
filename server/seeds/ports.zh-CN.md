# 港口中文对照数据编制说明

初版编制于 2026-10-27，本版修订于 2026-12-04。配套底表为 `loc251csv.zip`（UN/LOCODE 2025-1）。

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

商业港口身份沿用裁剪后的白名单。此次修订保留原表头、标准五字码、英文名和行序。

| 字段 | 含义 |
| --- | --- |
| `un_locode` | 当前 ZIP 解析后的标准代码，一码一行 |
| `name_en` | 与 ZIP 逐字一致的原始名称，用于防止错版或错配 |
| `name_zh` | 大陆通行中文港名、规范地名或项目编制译名 |
| `name_kind` | `existing` 表示有可追溯的同一地名或设施用名，`translated` 表示项目编制译名 |
| `source_ref` | 实体链接、字典出处或译名编制依据 |

本轮按原表行序分批复核全部 **4,246** 条，覆盖原有 **3,319** 条 `existing` 和 **927** 条 `translated`。共修订 **687** 条记录，含 **644** 条中文名修订及 **43** 条来源或类别修订。原 `existing` 中修订了 **305** 个中文名，原 `translated` 中修订了 **339** 个中文名。新快照有 **3,389** 条 `existing` 和 **857** 条 `translated`。

## 来源与编制方式

| 来源 | 本版已有名称条数 | 使用方式与署名 |
| --- | ---: | --- |
| Wikidata | 1,261 | 按 P1937 UN/LOCODE 关联，结合英文、国家或地区及别名判断实体。简体中文标签也是译名候选。逐行保留实体链接。 [Wikidata CC0 说明](https://www.wikidata.org/wiki/Wikidata:Licensing) |
| GeoNames | 712 | 结合城市表与 CN/JP/KR/TW/HK/MO 地名，按国家或地区、名称、行政区和可用坐标消歧。逐行保留 GeoNames ID 或链接。 [GeoNames 数据及许可](https://www.geonames.org/export/) |
| Forwarderkit | 936 | 采用同码且国家或地区、英文身份相符的中文候选。来源元数据注明 bmcx 港口资料及站点航线库。 [Forwarderkit 港口字典](https://forwarderkit.com/data/locodes.json) |
| 横滨市国内港口代码表 | 116 | 以代码、都道府县及假名读音核对日本港名，并使用大陆简体中文用字。 [横滨市国内港口代码表（2025-04）](https://www.city.yokohama.lg.jp/city-info/yokohamashi/yokohamako/kkihon/tokei/link.files/07_DomesticPortCodes2025-04.pdf) |
| 《世界地名翻译大辞典》 | 331 | 周定国主编，中国对外翻译出版公司，2008 年。以电子转录检索原名、异名及国别，逐项判断辞典所指是居民点、岛屿、河流或港口。 [图书馆书目](https://opac.uibe.edu.cn/opac/book/4ec64c36075888fed81a4a4bafbbc4e5) · [电子转录](https://github.com/karedoea/Global-name-translation) |
| 政府、国标编制资料和行业实例 | 33 | 优先核对口岸代码、现行专名和大陆海运使用场景，相关出处记录在对应行。 [GB/T 7407-2024 标准信息](https://openstd.samr.gov.cn/bzgk/std/newGbInfo?hcno=7136A39402A3F20A4619D01EC206F540) · [亚太港口服务组织](https://cn.apecpsn.org/apsn/u/cms/www/202311/2310491841rt.pdf#page=8) |

其余 857 条为项目译名。初稿中部分候选来自 Argos Translate en→zh 1.9，使用 OPUS-MT 模型（CC BY 4.0）。本轮结合原名、地区、港区信息与可用来源复核这些条目。长尾名称在只有当地原名可查时按语言和地点编译，行业用名仍可凭当地港务资料或订舱单证继续确认。同步只依赖已归档数据。 [Argos Translate 模型索引](https://github.com/argosopentech/argospm-index) · [OPUS-MT](https://github.com/Helsinki-NLP/Opus-MT)

## 2026-12-04 精审规则与代表性修订

- 先锁定代码、英文身份、国家或地区。歧义条目结合底表行政区、坐标和港务资料核对。城市、港区、码头和同名岛屿按实体显示，商业白名单的历史代码继续原样保留。
- 主干线优先采用大陆航运通行用名，普通地名参考《世界地名翻译大辞典》、大陆政府或新华社用名。按原语识别专名和通名。固定地名中的 Santo、San、New、Green、Rock、Point 等按当地用法核对，港、码头、湾及岛等通名按真实设施或地理语义处理。
- 中文字段使用简体和全角括号。等价别名和冗余国家说明从主名省略，确有重名风险时保留州、岛或港区等定位信息。保留“赤湾港”“鲸湾港”等通行港名。
- 中国港口按底表省份核对同音地名。日本和韩国有可查汉字名称的港口先核对当地写法。同名国家或都市词只在确认具体实体后采用对应译法。

| UN/LOCODE | 原中文名 | 修订后 | 核对依据 |
| --- | --- | --- | --- |
| `AEDXB` | 杜拜 | 迪拜 | 大陆通行译名。 [上海市政府](https://www.shanghai.gov.cn/nw4411/20240817/6927f640ce024885969a8c9b63d5ab63.html) |
| `AEJEA` | 杰布阿里 | 杰贝阿里港 | 大陆海运及经商机构用名。 [驻迪拜总领馆经商处](https://dubai.mofcom.gov.cn/jmxw/art/2026/art_4fab046a59f64137895e3a8e3081cc09.html) |
| `AEKHL` | 哈利法港／阿布扎比 | 哈利法港 | 保留具体港名。 [商务部阿联酋投资指南](https://www.mofcom.gov.cn/dl/gbdqzn/upload/alianqiu.pdf#page=25) |
| `SBNOR` | 诺鲁 | 诺罗 | 所罗门群岛新乔治亚岛 Noro 港，按当地原名音译。 [国际海道测量组织](https://iho.int/uploads/user/Capacity%20Building/Reports%20Assessments/2012/6-Solomon_Islands_Hydrographic_Review_Final.pdf#page=50) |
| `CNSNH` | 深滤 | 深沪港 | 福建泉州港深沪湾港区专名。 [福建省港航事业发展中心](https://jtyst.fujian.gov.cn/fjgh/ghzxxxgk/ghzxywdt/202608/t20260821_7202212.html) |
| `CNJGY` | 江阴 | 福州江阴港 | 对应福建江阴港区，与江苏江阴港分列。 [GB/T 7407 修订编制说明](https://std.samr.gov.cn/dcpspTools/gbPlan/download?path=%2Fzxd%2F2018104092%2F20_%E6%A0%87%E5%87%86%E8%B5%B7%E8%8D%89%2F20_DI_2018104092_%E4%B8%AD%E5%9B%BD%E5%8F%8A%E4%B8%96%E7%95%8C%E4%B8%BB%E8%A6%81%E6%B5%B7%E8%BF%90%E8%B4%B8%E6%98%93%E6%B8%AF%E5%8F%A3%E4%BB%A3%E7%A0%81.pdf) |
| `CNYGK` | 仰口 | 羊口港 | 对应山东寿光羊口，与江苏洋口港分列。 [GB/T 7407 修订编制说明](https://std.samr.gov.cn/dcpspTools/gbPlan/download?path=%2Fzxd%2F2018104092%2F20_%E6%A0%87%E5%87%86%E8%B5%B7%E8%8D%89%2F20_DI_2018104092_%E4%B8%AD%E5%9B%BD%E5%8F%8A%E4%B8%96%E7%95%8C%E4%B8%BB%E8%A6%81%E6%B5%B7%E8%BF%90%E8%B4%B8%E6%98%93%E6%B8%AF%E5%8F%A3%E4%BB%A3%E7%A0%81.pdf) |
| `DECGN` | 古龙 | 科隆 | 德国 Köln 大陆通行译名。 |
| `FIPOR` | 比约尔内堡港(波里) | 波里 | 芬兰 Pori 的通行译名。同一地名的瑞典语名称见底表。 |
| `GBFXT` | 弗利克斯托 | 菲利克斯托 | 海运实务用名。 [青岛海事法院](https://www.sdcourt.gov.cn/qdhsfy/394069/394031/4488840/index.html) |
| `INMAA` | 钦奈 | 金奈 | 印度 Chennai 主港。 [四川省商务厅](https://swt.sc.gov.cn/sccom/swdt/2023/12/6/67216a4b2a934238a368125466218708/files/%E5%9B%9B%E5%B7%9D%E5%A4%96%E8%B4%B8%E4%B8%9A%E5%8A%A1%E5%AE%9E%E6%93%8D%E6%8C%87%E5%8D%97%EF%BC%882023%E5%B9%B411%E6%9C%88%EF%BC%89.pdf#page=63) |
| `RUPRI` | 波罗奈斯克 | 普里莫尔斯克 | Primorsk 与萨哈林岛 Poronaisk 分列。 |
| `VCCRP` | 坎波顿园区(圣文森特和格林纳丁斯) | 坎登帕克港 | Campden Park 集装箱港，中文按当地原名音译。 [达飞船期](https://www.cma-cgm.com/ebusiness/schedules/terminal/detail/VCCRP-CPC) |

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
- `CNCIV` 依底表的广东 Civet 专名编译为“西维特港”，标准汉字专名仍待当地资料确认。

## 同步与维护

默认预览使用 `roncin-ctl` 内嵌的快照。更新底表及中文对照后重新构建并交付，生产用 `./roncin-ctl release` 同步。

```bash
# 仓库根目录：离线完整校验，不写库
go -C server run ./cmd/roncin-ctl seed sync -only ports

# 配置 DATABASE_SOURCE 后显式写入
go -C server run ./cmd/roncin-ctl seed sync -only ports -apply

# 自定义配套版本：先预览，确认后加 -apply
go -C server run ./cmd/roncin-ctl seed sync -only ports -source /path/to/loc252csv.zip -chinese-source /path/to/ports.zh-CN.csv -release 2025-2
```

日常同步读取归档 ZIP 与白名单 CSV。预览校验白名单的非空性、代码格式和唯一性、底表海港身份、英文名逐字一致、中文名、类别和来源。通过校验的港口按代码排序进入同步。应用时由存储层检查数据库冲突。新增及同来源更新都写入中文并刷新全拼、首字母检索；重复同步保留记录 ID，`dev-seed` 记录可被官方来源接管，其他来源同码冲突明确失败。存储层会自动将本次白名单中缺失的旧同源港口设为 `enabled=false`，保留数据库记录和既有订单引用。

升级官方发布包时重新核对商业筛选口径。白名单代码已从海港底表移除或英文身份发生变化时，须先更新白名单才能通过校验。ZIP 和 CSV 摘要分别打印，`source_hash` 为两个摘要的固定格式联合指纹，中文修订也能追溯。

## 本版验证

- `go -C server test -count=1 ./cmd/roncin-ctl/internal/seed -run 'Test.*Port'` 通过。白名单测试完整解析 17,524 个海港身份，保留 4,246 个，过滤 13,278 个，核心商业港覆盖和排除项断言全部通过。
- `go -C server test -count=1 ./cmd/roncin-ctl/internal/seed/...` 和 `go -C server vet ./cmd/roncin-ctl/internal/seed/...` 通过。
- `env -u DATABASE_SOURCE go -C server run ./cmd/roncin-ctl seed sync -only ports` 离线预览通过。UN/LOCODE 版本为 2025-1，中文覆盖 4,246/4,246，有效海港 4,246，无效原始行 0。
- 按 CSV 语法逐行比对修订前后的表头、前两列字节和顺序，校验 4,246 个唯一码、有中文、合法类别和非空来源。独立脚本和 `git diff --check` 均通过。
