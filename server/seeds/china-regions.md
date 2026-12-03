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

统一种子工具 `roncin-seed` 接入且数据库迁移完成后，在仓库根目录执行以下任一命令，将本地快照同步到数据库。同步过程无需联网访问民政部平台。

```bash
roncin-seed sync -only regions -apply
pnpm run sync:regions
```

## 联网刷新

从民政部平台重新抓取数据并更新快照文件时执行以下命令。该命令只刷新文件，数据库同步使用上面的离线命令。

```bash
roncin-seed sync -only regions -fetch-regions -write-regions-snapshot
```

刷新后核对 JSON 的条数、编码唯一性与父子关系，并同步更新本说明中的生成时间、统计和 SHA-256。可在仓库根目录执行 `sha256sum server/seeds/china-regions.json` 计算文件摘要。
