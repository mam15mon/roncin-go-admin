package ops

import (
	"context"
	"flag"
	"fmt"
	"io"
	"log/slog"

	"github.com/roncin/roncin-go-admin/server/cmd/roncin-ctl/internal/seed"
)

func runDeployment(ctx context.Context, flags *flag.FlagSet, args []string, initialize bool, out io.Writer) error {
	var options environmentFlags
	options.register(flags)
	var withBranches bool
	if initialize {
		flags.BoolVar(&withBranches, "with-branches", false, "补齐默认分公司 BJ/CD")
	}
	forceSeed := flags.Bool("force-seed", false, "强制重新比对并同步行业参考主数据")
	skipSeed := flags.Bool("skip-seed", false, "跳过行业参考主数据同步")
	if err := parseFlags(flags, args); err != nil {
		return err
	}
	db, err := openDatabase(ctx)
	if err != nil {
		return err
	}
	defer db.Close()

	fmt.Fprintln(out, "执行严格数据库迁移")
	if err := migrate(ctx, db, options.migrationsDir, false, out); err != nil {
		return err
	}
	if initialize {
		input := bootstrapInput()
		input.SkipDefaultBranchCompanies = !withBranches
		summary, err := bootstrapAdministrator(ctx, db, input)
		if err != nil {
			return fmt.Errorf("引导初始管理员失败: %w", err)
		}
		logProvisioningSummary(slog.New(slog.NewJSONHandler(out, nil)), summary, "初始管理员初始化或补齐已处理")
	}
	var batch *seed.Batch
	if !*skipSeed {
		fmt.Fprintln(out, "同步行业参考主数据")
		batch, err = seed.PrepareAll(ctx, options.seedsDir, io.Discard)
		if err != nil {
			return err
		}
		if err := batch.Apply(ctx, out, *forceSeed); err != nil {
			return err
		}
	}
	fmt.Fprintln(out)
	return printStatus(ctx, db, options, batch, out)
}
