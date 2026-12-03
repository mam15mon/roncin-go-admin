package migrations

import "embed"

// FS 包含正式 SQL 迁移文件。
//
//go:embed *.sql
var FS embed.FS
