package ops

import (
	"context"
	"database/sql"
	"fmt"
	"io"
	"io/fs"
	"os"

	"github.com/roncin/roncin-go-admin/server/internal/data"
	"github.com/roncin/roncin-go-admin/server/internal/platform/migration"
	"github.com/roncin/roncin-go-admin/server/migrations"
)

func migrationFiles(dir string) fs.FS {
	if dir == "" {
		return migrations.FS
	}
	return os.DirFS(dir)
}

func migrate(ctx context.Context, db *sql.DB, dir string, repair bool, out io.Writer) error {
	var permissionSummary *data.PermissionManifestSyncSummary
	var orderOptionsSummary *data.DefaultOrderOptionsSyncSummary
	repairedCount := 0
	if err := migration.ApplyFS(ctx, db, migrationFiles(dir), migration.Options{
		AllowChecksumRepair: repair,
		PostStep: func(conn *sql.Conn) error {
			// 权限、默认选项和工作台锚点在迁移锁释放前同步。
			var err error
			permissionSummary, err = data.SyncPermissionManifest(ctx, conn)
			if err != nil {
				return err
			}
			orderOptionsSummary, err = data.SyncDefaultOrderOptions(ctx, conn)
			if err != nil {
				return err
			}
			return data.BackfillRoleWorkspaceAnchors(ctx, conn)
		},
		ChecksumRepaired: func(version, oldChecksum, newChecksum string) {
			repairedCount++
			fmt.Fprintf(out, "已重录迁移 %s 的校验和（文件在应用后被修改过）：\n  旧 %s\n  新 %s\n", version, oldChecksum, newChecksum)
		},
	}); err != nil {
		return fmt.Errorf("执行数据库迁移失败: %w", err)
	}
	if repairedCount > 0 {
		fmt.Fprintln(out, "提示：重录校验和只更新迁移记录，不会补执行文件修改对应的 DDL；若运行时报缺表缺列，请核对迁移差异或重建开发库。")
	}
	if err := data.BackfillSelectorSearchKeywords(ctx, db); err != nil {
		return fmt.Errorf("回填下拉候选项拼音检索键失败: %w", err)
	}
	fmt.Fprintf(out, "权限清单已同步：新增 %d 项，更新 %d 项，移除 %d 项，补齐角色依赖 %d 项\n", permissionSummary.Created, permissionSummary.Updated, permissionSummary.Removed, permissionSummary.Attached)
	fmt.Fprintf(out, "订单主数据种子已同步：补齐 %d 项\n", orderOptionsSummary.Created)
	return nil
}
