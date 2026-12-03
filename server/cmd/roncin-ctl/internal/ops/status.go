package ops

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"strings"

	"github.com/roncin/roncin-go-admin/server/cmd/roncin-ctl/internal/seed"
	"github.com/roncin/roncin-go-admin/server/internal/platform/migration"
)

func printStatus(ctx context.Context, db *sql.DB, options environmentFlags, batch *seed.Batch, out io.Writer) error {
	status, err := migration.StatusFS(ctx, db, migrationFiles(options.migrationsDir))
	if err != nil {
		return fmt.Errorf("检查数据库迁移状态: %w", err)
	}
	fmt.Fprintln(out, "数据库迁移")
	if options.migrationsDir == "" {
		fmt.Fprintln(out, "来源：内嵌")
	} else {
		fmt.Fprintf(out, "来源：目录 %s\n", options.migrationsDir)
	}
	initState := "尚未初始化"
	if status.Initialized {
		initState = "已初始化"
	}
	fmt.Fprintf(out, "%s，迁移总数 %d，已应用 %d，待应用 %d\n", initState, status.Total, status.Applied, status.Pending)
	fmt.Fprintf(out, "当前版本：%s，最新版本：%s\n", versionLabel(status.LatestApplied), versionLabel(status.LatestLocal))
	if len(status.ChecksumMismatches) > 0 {
		fmt.Fprintf(out, "校验和漂移：%s\n", strings.Join(status.ChecksumMismatches, "、"))
	}
	if len(status.MissingLocal) > 0 {
		fmt.Fprintf(out, "本地缺失已应用的迁移：%s\n", strings.Join(status.MissingLocal, "、"))
	}

	fmt.Fprint(out, "\n管理入口与组织\n")
	var adminErr error
	if status.Initialized {
		adminErr = printAdminStatus(ctx, db, out)
	} else {
		fmt.Fprintln(out, "尚未初始化。")
	}
	fmt.Fprint(out, "\n行业参考主数据\n")
	seedErr := seed.PrintStatus(ctx, out, options.seedsDir, status.Initialized, batch)
	return errors.Join(adminErr, seedErr)
}

func versionLabel(version string) string {
	if version == "" {
		return "-"
	}
	return version
}

func printAdminStatus(ctx context.Context, db *sql.DB, out io.Writer) error {
	const tablesQuery = `SELECT to_regclass(quote_ident(current_schema()) || '.organizations') IS NOT NULL
		AND to_regclass(quote_ident(current_schema()) || '.users') IS NOT NULL`
	var available bool
	if err := db.QueryRowContext(ctx, tablesQuery).Scan(&available); err != nil {
		return fmt.Errorf("检查管理入口所需的数据库表: %w", err)
	}
	if !available {
		fmt.Fprintln(out, "尚未初始化。")
		return nil
	}

	const query = `SELECT
		(SELECT count(*) FROM organizations WHERE kind = 'system'),
		(SELECT min(code || ' ' || name || CASE WHEN enabled THEN '（启用）' ELSE '（停用）' END) FROM organizations WHERE kind = 'system'),
		(SELECT count(*) FROM users WHERE is_bootstrap_admin),
		(SELECT min(username || CASE WHEN enabled AND NOT pending_assignment THEN '（启用）' ELSE '（不可用）' END) FROM users WHERE is_bootstrap_admin),
		(SELECT count(*) FROM organizations WHERE kind = 'company' AND enabled),
		(SELECT string_agg(code, '、' ORDER BY code) FROM organizations WHERE kind = 'company' AND enabled)`
	var workspaces, admins, branches int
	var workspace, admin, codes sql.NullString
	if err := db.QueryRowContext(ctx, query).Scan(&workspaces, &workspace, &admins, &admin, &branches, &codes); err != nil {
		return fmt.Errorf("读取管理入口与组织: %w", err)
	}
	printUniqueStatus(out, "系统工作台", workspaces, workspace.String)
	printUniqueStatus(out, "初始管理员", admins, admin.String)
	fmt.Fprintf(out, "启用分公司：%d 家", branches)
	if codes.Valid {
		fmt.Fprintf(out, "（%s）", codes.String)
	}
	fmt.Fprintln(out)
	return nil
}

func printUniqueStatus(out io.Writer, label string, count int, value string) {
	switch count {
	case 0:
		fmt.Fprintf(out, "%s：尚未设置\n", label)
	case 1:
		fmt.Fprintf(out, "%s：%s\n", label, value)
	default:
		fmt.Fprintf(out, "%s：异常，发现 %d 项，应只有一项\n", label, count)
	}
}
