package ops

import (
	"context"
	"database/sql"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"os"
	"strings"

	"entgo.io/ent/dialect"
	entsql "entgo.io/ent/dialect/sql"
	"github.com/roncin/roncin-go-admin/server/internal/data"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/organization"
	"github.com/roncin/roncin-go-admin/server/internal/platform/migration"
	"github.com/roncin/roncin-go-admin/server/internal/security/password"
)

func runBootstrap(ctx context.Context, flags *flag.FlagSet, args []string, out io.Writer) error {
	dir := flags.String("dir", "", "迁移文件目录，默认使用内嵌资源")
	syncOnly := flags.Bool("sync-permissions", false, "仅同步权限清单")
	seedBranchesOnly := flags.Bool("seed-branches", false, "仅为已初始化的库补齐默认分公司和管理员授权")
	if err := parseFlags(flags, args); err != nil {
		return err
	}
	db, err := openDatabase(ctx)
	if err != nil {
		return err
	}
	defer db.Close()

	logger := slog.New(slog.NewJSONHandler(out, nil))
	if *syncOnly {
		summary, err := data.SyncPermissionManifest(ctx, db)
		if err != nil {
			return fmt.Errorf("同步权限清单失败: %w", err)
		}
		logger.Info("权限清单已同步", "created", summary.Created, "updated", summary.Updated, "removed", summary.Removed, "attached", summary.Attached)
		return nil
	}
	if *seedBranchesOnly {
		summary, err := seedBranchCompanies(ctx, db)
		if err != nil {
			return fmt.Errorf("补齐默认分公司失败: %w", err)
		}
		logProvisioningSummary(logger, summary, "默认公司种子及初始管理员授权已处理")
		return nil
	}
	summary, err := bootstrapWithMigrations(ctx, db, bootstrapInput(), *dir)
	if err != nil {
		return fmt.Errorf("引导初始管理员失败: %w", err)
	}
	logProvisioningSummary(logger, summary, "初始管理员初始化或补齐已处理")
	return nil
}

func bootstrapInput() data.BootstrapAdministratorInput {
	input := data.BootstrapAdministratorInput{
		Username:         strings.ToLower(strings.TrimSpace(os.Getenv("BOOTSTRAP_ADMIN_USERNAME"))),
		DisplayName:      strings.TrimSpace(os.Getenv("BOOTSTRAP_ADMIN_DISPLAY_NAME")),
		PlainPassword:    os.Getenv("BOOTSTRAP_ADMIN_PASSWORD"),
		OrganizationCode: strings.TrimSpace(os.Getenv("BOOTSTRAP_ORGANIZATION_CODE")),
		OrganizationName: strings.TrimSpace(os.Getenv("BOOTSTRAP_ORGANIZATION_NAME")),
		HashPassword:     password.Hash,
	}
	if input.OrganizationCode == "" {
		input.OrganizationCode = "SYSTEM"
	}
	if input.OrganizationName == "" {
		input.OrganizationName = "系统管理"
	}
	return input
}

func bootstrapWithMigrations(ctx context.Context, db *sql.DB, input data.BootstrapAdministratorInput, dir string) (*data.AdministratorProvisioningSummary, error) {
	if err := migration.ApplyFS(ctx, db, migrationFiles(dir), migration.Options{}); err != nil {
		return nil, fmt.Errorf("执行正式迁移失败: %w", err)
	}
	return bootstrapAdministrator(ctx, db, input)
}

func bootstrapAdministrator(ctx context.Context, db *sql.DB, input data.BootstrapAdministratorInput) (*data.AdministratorProvisioningSummary, error) {
	client := ent.NewClient(ent.Driver(entsql.OpenDB(dialect.Postgres, db)))
	var summary *data.AdministratorProvisioningSummary
	err := data.WithClientTx(ctx, client, func(tx *ent.Tx) error {
		var err error
		summary, err = data.BootstrapAdministrator(ctx, tx, input)
		return err
	})
	return summary, err
}

func logProvisioningSummary(logger *slog.Logger, summary *data.AdministratorProvisioningSummary, message string) {
	result := "已完成全部可用工作台授权"
	if len(summary.Skipped) > 0 {
		result = "已完成可处理项，仍有跳过项，请人工恢复后重跑"
	}
	logger.Info(message, "result", result, "username", summary.Username, "account.created", summary.AccountCreated, "companies.created", summary.CompaniesCreated, "memberships.created", summary.MembershipsCreated, "bindings.created", summary.BindingsCreated, "workspaces.satisfied", summary.Satisfied, "companies.skipped", len(summary.Skipped))
	for _, item := range summary.Skipped {
		logger.Warn("公司管理员授权已跳过", "organization.id", item.OrganizationID.String(), "organization.code", item.OrganizationCode, "reason", item.Reason)
	}
}

// seedBranchCompanies 补建默认公司并补齐唯一初始管理员的实际工作台授权。
func seedBranchCompanies(ctx context.Context, db *sql.DB) (*data.AdministratorProvisioningSummary, error) {
	client := ent.NewClient(ent.Driver(entsql.OpenDB(dialect.Postgres, db)))
	system, err := client.Organization.Query().Where(organization.KindEQ(organization.KindSystem)).Only(ctx)
	if err != nil {
		return nil, fmt.Errorf("查找系统工作台: %w", err)
	}
	var summary *data.AdministratorProvisioningSummary
	err = data.WithClientTx(ctx, client, func(tx *ent.Tx) error {
		var err error
		summary, err = data.CreateDefaultBranchCompanies(ctx, tx, system.ID)
		return err
	})
	return summary, err
}
