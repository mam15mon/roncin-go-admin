package seeds

import "embed"

// FS 包含行业参考主数据归档。
//
//go:embed shipping-agents.hgj.20261027.json SMDG_Liner-codes-list-20260903.xlsx shipping-lines.zh-CN.csv loc251csv.zip ports.zh-CN.csv airlines.dat airlines.zh-CN.csv airports.csv airports.zh-CN.csv china-regions.json
var FS embed.FS
