# 中国行政区划离线快照说明

## 来源与归档口径

数据源为[民政部全国行政区划信息查询平台](https://dmfw.mca.gov.cn/)，来源标识为 `MCA_DMFW`，版本标识沿用平台数据表名 `china_geo_names`。

本版于 `2026-12-03T01:26:26Z` 从本地 PostgreSQL 的 `administrative_regions` 表只读导出，收录 `source = 'MCA_DMFW'` 且 `enabled = true` 的全部记录。该时间是快照生成时间。文件使用 UTF-8 编码，按 12 位行政区划编码升序排列，保留原始层级、父码和区划类型。

| 层级 | 条数 |
| --- | ---: |
| 省级（1） | 33 |
| 市级（2） | 333 |
| 区县级（3） | 2,847 |
| 合计 | 3,213 |

省级记录的父码为 `null`。市级记录引用省级记录，区县级记录引用市级记录或直接引用省级记录，其中 118 条区县级记录直接引用省级记录。

[china-regions.json](china-regions.json) 的 SHA-256 为 `6fa0e1cff671af82f86ceae7fb62193ced69a7f9076caf1f8d68d7b71c9d294f`。

## 离线同步

数据库迁移完成后，由环境提供 `DATABASE_SOURCE`，运行以下任一命令同步内嵌快照。
二进制可以在任意目录执行，`go run` 命令从仓库根目录执行。

```bash
./roncin-ctl seed sync -only regions -apply
go -C server run ./cmd/roncin-ctl seed sync -only regions -apply
```

## 联网刷新

从民政部平台重新抓取数据并更新快照文件时执行以下命令。指定 `-seeds-dir` 时写入该目录，否则探测 `seeds/` 或 `server/seeds/`。刷新并审阅归档后重新构建运维工具，部署时使用 `./roncin-ctl release` 同步入库。

```bash
./roncin-ctl seed sync -only regions -fetch-regions -write-regions-snapshot
```

刷新后核对 JSON 的条数、编码唯一性与父子关系，并同步更新本说明中的生成时间、统计和 SHA-256。可在仓库根目录执行 `sha256sum server/seeds/china-regions.json` 计算文件摘要。
