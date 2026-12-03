package ops

import (
	"context"
	"database/sql"
	"flag"
	"fmt"
	"io"
	"os"
	"strings"

	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/roncin/roncin-go-admin/server/cmd/roncin-ctl/internal/seed"
)

type environmentFlags struct {
	migrationsDir string
	seedsDir      string
}

func (options *environmentFlags) register(flags *flag.FlagSet) {
	flags.StringVar(&options.migrationsDir, "dir", "", "迁移文件目录，默认使用内嵌资源")
	flags.StringVar(&options.seedsDir, "seeds-dir", "", "种子目录，默认使用内嵌资源")
}

// Run 分派统一运维命令。
func Run(ctx context.Context, args []string, out, stderr io.Writer) error {
	const usage = `用法：roncin-ctl <命令> [参数]

  init      首次建库、创建初始管理员并同步行业参考主数据
  release   执行严格迁移并同步行业参考主数据
  status    只读检查迁移、管理入口与行业参考主数据
  migrate   执行迁移及迁移后步骤
  bootstrap 初始化或补齐管理员与默认公司
  seed      预览、同步或检查行业参考主数据

使用 roncin-ctl <命令> -h 查看子命令参数。`
	if len(args) == 0 {
		fmt.Fprintln(stderr, usage)
		return fmt.Errorf("请指定命令")
	}
	command, rest := args[0], args[1:]
	flags := flag.NewFlagSet("roncin-ctl "+command, flag.ContinueOnError)
	flags.SetOutput(stderr)
	switch command {
	case "-h", "--help", "help":
		fmt.Fprintln(out, usage)
		return nil
	case "init", "release":
		return runDeployment(ctx, flags, rest, command == "init", out)
	case "status":
		var options environmentFlags
		options.register(flags)
		if err := parseFlags(flags, rest); err != nil {
			return err
		}
		db, err := openDatabase(ctx)
		if err != nil {
			return err
		}
		defer db.Close()
		return printStatus(ctx, db, options, nil, out)
	case "migrate":
		dir := flags.String("dir", "", "迁移文件目录，默认使用内嵌资源")
		repair := flags.Bool("allow-checksum-repair", false, "允许重录已执行迁移的校验和（仅开发环境使用）")
		if err := parseFlags(flags, rest); err != nil {
			return err
		}
		db, err := openDatabase(ctx)
		if err != nil {
			return err
		}
		defer db.Close()
		return migrate(ctx, db, *dir, *repair, out)
	case "bootstrap":
		return runBootstrap(ctx, flags, rest, out)
	case "seed":
		return seed.Run(ctx, rest, out, stderr)
	default:
		return fmt.Errorf("未知命令 %q，使用 roncin-ctl -h 查看帮助", command)
	}
}

func parseFlags(flags *flag.FlagSet, args []string) error {
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() != 0 {
		return fmt.Errorf("不支持的位置参数：%s", strings.Join(flags.Args(), " "))
	}
	return nil
}

func openDatabase(ctx context.Context) (*sql.DB, error) {
	source := strings.TrimSpace(os.Getenv("DATABASE_SOURCE"))
	if source == "" {
		return nil, fmt.Errorf("DATABASE_SOURCE 不能为空")
	}
	db, err := sql.Open("pgx", source)
	if err != nil {
		return nil, fmt.Errorf("打开数据库失败: %w", err)
	}
	if err := db.PingContext(ctx); err != nil {
		db.Close()
		return nil, fmt.Errorf("连接数据库失败: %w", err)
	}
	return db, nil
}
