# 船公司中文对照与 seed 命令

初版编制于 2026-10-27，本轮修订于 2026-12-04。底表为 `SMDG_Liner-codes-list-20260903.xlsx`。

`shipping-lines.zh-CN.csv` 覆盖底表全部 **360** 条记录，按 SMDG 三位代码排序。
中文覆盖 **100%**，中文显示名重复 **0** 条。底表用于核对代码、英文主体、地域及关联公司，
项目另行维护中文显示名。

## 字段与编制口径

| 字段 | 说明 |
| --- | --- |
| `smdg_code` | 底表三位代码，含数字的 `G2O`、`TI2` 同样有效 |
| `name_en` | 与底表英文身份一致，比较时忽略排版换行及连续空白，仍保留全部单词、大小写和标点 |
| `name_zh` | 简体中文显示名，可保留原品牌或缩写，例如 TI2 |
| `name_kind` | `existing` 为有中文用名依据，`translated` 为项目编译名 |
| `source_ref` | 已有名称出处，或编制方式及身份核对说明 |

本轮以底表公司英文名为锚点逐行审阅 **360** 条，更新 **143** 条记录，其中 **114** 条修改了
中文名，**29** 条补充了名称类别或来源。修订后有 **86** 条 `existing`、**274** 条 `translated`，
首版分别为 36 条、324 条。已有用名优先采用船司官网、双语备案、上市公司披露和港口资料，
并参考大陆货代用名。缺少可核实中文用名的主体继续使用编译名，优先保留有辨识度的品牌，
用集运、船务、支线等常见词表示业务，必要时注明地域。编译名用于业务显示。

## 本轮主要修订

| SMDG 代码 | 原中文名 | 修订后 | 核对依据 |
| --- | --- | --- | --- |
| `ASL` | 亚海航运 | A.A.航运（以色列） | 底表和 BIC 均指向以色列的 A.A. Shipping。亚海航运的英文名为 ASEAN Seas Line。[BIC 登记](https://www.bic-code.org/bic-codes/aaiu/) · [亚海航运官网](https://www.line-asl.com/gyasl/index_13.aspx) |
| `AAS`、`GLO`、`JHS` | 安达曼亚洲航运、环球帆船海运、联手航运 | 曼海船务（亚洲）、格洛航运、汇合航运 | 三家公司的双语登记。[香港公司注册处 · 曼海](https://www.cr.gov.hk/docs/wrpt/RNC063_01.01.2024-07.01.2024.pdf) · [格洛](https://www.cr.gov.hk/docs/wrpt/wk_new%26changednamecoys_20120206.pdf) · [汇合](https://www.cr.gov.hk/docs/wrpt/RNC063_2023.07.31-2023.08.06.pdf) |
| `BTL` | 孟加拉虎航运 | 孟虎航运 | Bengal Tiger Line 的港口用名。[招商局港口](https://www.portshekou.com/hzzgg/) |
| `CAU` | 南美邮船澳洲公司 | 南美邮船南方公司 | 年报列其为 CSAV 的智利子公司，显示名保留 Austral 的南方含义。[CSAV 年报](https://www.csav.com/wp-content/uploads/2026/04/Memoria-CSAV-2025.pdf#page=119) |
| `CSE`、`HED` | 鑫金海航运、海德航运 | 新鑫海航运、合德航运（香港） | 两家公司的中英文提单登记。[新鑫海](https://www.chineseshipping.com.cn/BL/blshow.jsp?blid=5703&bltype=2) · [合德](https://www.chineseshipping.com.cn/BL/blzcd02.jsp?blcompany=&bljnw=1&bltype=2&blzcd=%E4%B8%AD%E5%9B%BD&pageno=2) |
| `CXL`、`KWL` | 辰信综合航运、卡瓦船务（香港） | 辰鑫综合航运、嘉华航运（香港） | 香港注册名称和船司自称。[香港公司注册处](https://www.cr.gov.hk/docs/wrpt/RNC063_2022.11.14-2022.11.20.pdf) · [嘉华航运官网](https://kawashipping.net/) |
| `NDS`、`UFE` | 尼罗河荷兰非洲航运、联羽航运 | 尼罗河航运、优尼菲尔德 | 大陆货代船期用名。[尼罗河航运](https://www.yuntisoft.com/ship/NDS.html) · [优尼菲尔德](https://www.5688.cn/shipowner/unifeeder.html) |
| `SCS`、`XPF` | 海运联合体、X-Press支线航运 | 新加坡海运、X-Press支线 | `SCS` 对应 Sea Consortium 公司主体，`XPF` 对应其支线品牌。[招商局港口](https://www.portshekou.com/hzzgg/) · [X-Press Feeders 官网](https://www.x-pressfeeders.com/) |
| `SJJ`、`SWI` | 上港锦江、太古船务 | 锦江航运、太古轮船 | 使用船司自称。[锦江航运官网](https://pa.jjshipping.cn/) · [太古轮船官网](https://www.swireshipping.com/information/zh-hans/termsofuse/) |
| `SLG` | 海传奇航运 | 海杰航运 | Sea Legend Line 与 `SLA` 的海领船务各有独立主体。[福州外代名录](https://www.penavicofz.com/e_commerceui/SystemManage/CompanyList.aspx?List=Init&subModule=Com) |
| `SMC`、`PES` | 山东海运、半岛快航（香港） | 山东远洋海运、山东远洋半岛速航（香港） | 山东远洋的集团名称及香港子公司名称。[青岛港年报](https://www.hkexnews.hk/listedco/listconews/sehk/2025/0428/2025042800871.pdf#page=78) · [香港公司注册处](https://www.cr.gov.hk/docs/wrpt/RNC063_2025.12.22-2025.12.28.pdf#page=156) |

- `CNC` 对应 DONGSUE Shipping 的项目编译名「东穗航运」，正利航业对应 `CLN`。
  `PAN` 的「泛洲海运」对应 Pan Continental Shipping，STX Pan Ocean 对应 `STX`。
  `DJS` 为东进商船，锦江航运对应 `SJJ`。[泛洲海运中英文对照](https://chartering.sol.com.cn/newsHangQing/14.html)
- `SML` 对应 Seaboard Marine，沿用归档校验所用的项目编译名「海滨海运」。已检得的中文媒体用名还有
  「西博德海运」，该用名暂无大陆行业佐证。森罗商船对应 `SLC` 的 SM Line。[Seaboard Marine 公司介绍](https://www.seaboardmarine.com/about/) · [西博德海运报道](https://stock.ltn.com.tw/article/zczzpa5gwcz9)
- `PHL` 的底表主体为 PHL Containers Line，按品牌显示为「PHL集装箱航运」。行业同码用法中
  上海浦海的英文全称为 Shanghai Puhai Shipping。[同名注册记录](https://www.sgpbusiness.com/company/Phl-Containers-Line) · [上海浦海中英文对照](https://www.yuntisoft.com/ship/PHL.html)
- 海丰集运（新海丰集装箱运输）、长锦商船、中国外运集运和中谷海运（新加坡）分别对应
  `SIT`、`SMM`、`SNL` 和 `ZGL`。达飞旗下 Containerships 对应 `CSH`，项目短名为「达飞短海」。
  [海丰国际](https://www.sitc.com/show.asp?id=323) · [Containerships](https://www.containerships.eu/)
- 达贸轮船、南非航运、运达航运、日本邮船、商船三井、川崎汽船、欧富航运与礼诺航运在此版底表中
  没有独立记录。底表工作簿的变更记录注明南非航运的 `SCL` 已删除。

## 命令与更新行为

默认预览使用 `roncin-ctl` 内嵌的快照。更新底表及中文对照后重新构建并交付，生产用 `./roncin-ctl release` 同步。
以下命令从仓库根目录执行。

```bash
# 初始化时先执行含数字 SMDG 代码的数据库约束迁移
pnpm run migrate:server

# 完整离线校验，不要求数据库连接
go -C server run ./cmd/roncin-ctl seed sync -only shipping-lines

# 配置 DATABASE_SOURCE 后单独导入船公司或补齐中文，同时刷新检索键
go -C server run ./cmd/roncin-ctl seed sync -only shipping-lines -apply

# 日常发版执行严格迁移并同步六类行业数据
pnpm run ctl:release

# 自定义底表必须同时提供与之匹配的完整中文表；预览后加 -apply 写库
go -C server run ./cmd/roncin-ctl seed sync -only shipping-lines -source /path/to/liners.xlsx -chinese-source /path/to/shipping-lines.zh-CN.csv
```

中文表默认取 Excel 同目录的 `shipping-lines.zh-CN.csv`，不需要手工导入中文或额外参数。
新建及已有同来源记录都写入中文，保留船公司 ID 和订单引用，重复执行不会新增重复船司。
既有同步规则仍会更新同来源的名称、启用状态、国家、联盟、网址及箱号前缀，并停用底表已撤销的
同来源船司；其他来源占用同码时显式拒绝，管理员修改同来源记录会由 seed 覆盖。

同步只读取归档文件，不联网翻译。缺行、多行、重复代码、英文身份不符、无效中文、
非法名称类别或来源为空都会在连接数据库前失败，不再把英文复制到中文字段。
预览显示中文覆盖、两类数量、Excel 与 CSV 各自的 SHA-256 和联合摘要。
`-apply` 需要数据库连接，写入时校验同码冲突，并在同步元数据中记录版本与联合摘要。

升级底表时必须同步维护中文表的新增、撤销和英文更名；业务人员修订编译名时修改 CSV 并保留依据，
再运行原 seed 命令即可；后续仅修订中文表无需新增 Schema 迁移或生成前端客户端。

## 验证

本轮比较新旧 CSV 的代码和英文名，并与 Excel 底表核对。归档校验覆盖 360 条数据、
代码顺序及英文身份，另检查中文显示名无重名。Go 测试包括船司专项和 seed 全包，
其中全包包含中文归档校验、错误输入矩阵及离线预览。实际写入记录来自首版的独立测试库。

- 底表 YQN 公司名包含排版换行，CSV 去除换行前的行尾空格；匹配仅忽略空白差异，
  数据库仍保存底表原文，不会因排版空白把同一公司误判为错版。
- 首版在独立 PostgreSQL 测试库执行正式迁移，从 1 条英文占位旧记录开始运行 seed：
  首次新增 359、更新 1，再次新增 0、更新 360。数据库中文与 CSV 逐项一致，英文身份一致并保留底表排版原文，
  所有记录启用且检索键非空，旧记录 ID 保持。
- 首版依据 BIC 登记校正箱号前缀。长荣保留 `EMCU`，海洋网联、高丽海运、美森轮船分别使用
  `ONEU`、`KMTU`、`MATU`。同步前校验箱号前缀为三位字母加 `U/J/Z`。
  [EMCU](https://www.bic-code.org/bic-codes/emcu/) · [ONEU](https://www.bic-code.org/bic-codes/oneu/) · [KMTU](https://www.bic-code.org/bic-codes/kmtu/) · [MATU](https://www.bic-code.org/bic-codes/matu/)
- `TestShippingLineChineseSyncPostgres` 经正式迁移的隔离 Schema 验证新旧中文写入、
  代码/中英文/拼音检索、订单引用及箱号前缀保持、来源冲突，以及含数字代码入库。
  `TestShippingLineCodeSchemaMetadata` 检查 Ent 生成约束与正式迁移一致。
