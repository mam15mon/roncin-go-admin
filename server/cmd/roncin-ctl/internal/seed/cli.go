package seed

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"

	seeddata "github.com/roncin/roncin-go-admin/server/cmd/roncin-ctl/internal/seeddata"
	"github.com/roncin/roncin-go-admin/server/internal/data"
	"github.com/roncin/roncin-go-admin/server/seeds"
)

type dataset struct {
	key, name, sourceFile, chineseFile string
	load                               func(context.Context, io.Writer, input) (prepared, error)
}

var datasets = []dataset{
	{data.DatasetShippingAgents, "船代", shippingAgentSnapshotFile, "", loadShippingAgents},
	{data.DatasetShippingLines, "船公司", "SMDG_Liner-codes-list-20260903.xlsx", "shipping-lines.zh-CN.csv", loadShippingLines},
	{data.DatasetPorts, "海港", "loc251csv.zip", "ports.zh-CN.csv", loadPorts},
	{data.DatasetAirlines, "航司", "airlines.dat", "airlines.zh-CN.csv", loadAirlines},
	{data.DatasetAirports, "机场", "airports.csv", "airports.zh-CN.csv", loadAirports},
	{data.DatasetRegions, "行政区划", regionSnapshotFile, "", loadRegions},
}

type input struct {
	source, chineseSource seedFile
	release, snapshotPath string
	fetchRegions          bool
	customSource          bool
}

type archive struct {
	files fs.FS
	dir   string
}

type seedFile struct {
	files fs.FS
	path  string
	label string
}

func (f seedFile) read() ([]byte, error) {
	if f.files == nil {
		return os.ReadFile(f.path)
	}
	return fs.ReadFile(f.files, f.path)
}

func (f seedFile) String() string {
	return versionOr(f.label, f.path)
}

func (a archive) file(name string) seedFile {
	label := "内嵌/" + name
	if a.dir != "" {
		label = filepath.Join(a.dir, name)
	}
	return seedFile{files: a.files, path: name, label: label}
}

type prepared struct {
	source, version, hash string
	apply                 func(context.Context, *data.IndustryReferenceSyncStore, data.IndustryReferenceSyncOptions) (data.IndustryReferenceSyncResult, error)
}

// Batch 保留已校验的输入，发版后的状态检查复用这批数据的版本和摘要。
type Batch struct {
	archive  archive
	datasets []dataset
	entries  []prepared
}

func Run(ctx context.Context, args []string, out, stderr io.Writer) error {
	if len(args) == 0 {
		return errors.New("用法：roncin-ctl seed <sync|status> [参数]，使用 -h 查看帮助")
	}
	switch args[0] {
	case "-h", "--help", "help":
		fmt.Fprintln(out, "用法：roncin-ctl seed <sync|status> [参数]，使用子命令 -h 查看帮助")
		return nil
	case "sync":
		return runSync(ctx, args[1:], out, stderr)
	case "status":
		return runStatus(ctx, args[1:], out, stderr)
	default:
		return fmt.Errorf("未知子命令 %q，可用命令：sync、status", args[0])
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

func runSync(ctx context.Context, args []string, out, stderr io.Writer) error {
	flags := flag.NewFlagSet("roncin-ctl seed sync", flag.ContinueOnError)
	flags.SetOutput(stderr)
	seedsDir := flags.String("seeds-dir", "", "种子目录，默认使用内嵌资源")
	only := flags.String("only", "", "逗号分隔的目录：shipping-agents,shipping-lines,ports,airlines,airports,regions（unlocode 等同 ports）")
	apply := flags.Bool("apply", false, "写入数据库；默认只预览")
	force := flags.Bool("force", false, "忽略已记录的内容哈希，重新比对并写入")
	fetch := flags.Bool("fetch-regions", false, "从民政部抓取行政区划")
	writeSnapshot := flags.Bool("write-regions-snapshot", false, "将抓取结果写到种子目录的 china-regions.json")
	source := flags.String("source", "", "覆盖单个数据集的底表或快照路径；航司也支持 URL")
	chineseSource := flags.String("chinese-source", "", "覆盖单个数据集的配套中文 CSV 路径")
	release := flags.String("release", "", "覆盖单个数据集的版本")
	if err := parseFlags(flags, args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return nil
		}
		return err
	}
	selected, err := selectDatasets(*only)
	if err != nil {
		return err
	}
	provided := make(map[string]bool)
	flags.Visit(func(f *flag.Flag) { provided[f.Name] = true })
	if (provided["source"] || provided["chinese-source"] || provided["release"]) && (strings.TrimSpace(*only) == "" || len(selected) != 1) {
		return errors.New("-source、-chinese-source 和 -release 仅允许在 -only 指定单个数据集时使用")
	}
	if provided["chinese-source"] && selected[0].chineseFile == "" {
		return fmt.Errorf("%s不支持 -chinese-source", selected[0].name)
	}
	if *writeSnapshot && !*fetch {
		return errors.New("-write-regions-snapshot 必须配合 -fetch-regions 使用")
	}
	if *fetch && !slices.ContainsFunc(selected, func(d dataset) bool { return d.key == data.DatasetRegions }) {
		return errors.New("-fetch-regions 要求选中 regions")
	}
	if *fetch && provided["source"] {
		return errors.New("-fetch-regions 从民政部读取，不能同时指定 -source")
	}
	archives, err := resolveArchive(*seedsDir)
	if err != nil {
		return err
	}
	request := input{
		source: seedFile{path: resolveSourcePath(*source)}, chineseSource: seedFile{path: resolveSourcePath(*chineseSource)},
		release: strings.TrimSpace(*release), fetchRegions: *fetch,
	}
	if *writeSnapshot {
		dir := archives.dir
		if dir == "" {
			dir, err = findSnapshotDir()
			if err != nil {
				return err
			}
		}
		request.snapshotPath = filepath.Join(dir, regionSnapshotFile)
	}
	batch, err := loadDatasets(ctx, out, selected, archives, request)
	if err != nil {
		return err
	}
	if !*apply {
		fmt.Fprintln(out, "预览完成。使用 -apply 写入数据库。")
		return nil
	}
	return batch.Apply(ctx, out, *force)
}

// PrepareAll 读取并校验全部行业主数据。
func PrepareAll(ctx context.Context, dir string, out io.Writer) (*Batch, error) {
	archives, err := resolveArchive(dir)
	if err != nil {
		return nil, err
	}
	return loadDatasets(ctx, out, datasets, archives, input{})
}

func (b *Batch) Apply(ctx context.Context, out io.Writer, force bool) error {
	store, cleanup, err := seeddata.OpenStore()
	if err != nil {
		return fmt.Errorf("初始化同步存储失败: %w", err)
	}
	defer cleanup()
	for i, entry := range b.entries {
		d := b.datasets[i]
		result, err := entry.apply(ctx, store.IndustryReferenceSyncStore, data.IndustryReferenceSyncOptions{Force: force})
		if err != nil {
			return fmt.Errorf("%s同步失败: %w", d.name, err)
		}
		printResult(out, d.name, result)
	}
	return nil
}

func printResult(out io.Writer, name string, result data.IndustryReferenceSyncResult) {
	if result.Skipped {
		fmt.Fprintf(out, "%s：已跳过（哈希未变更，未变 %d）\n", name, result.Unchanged)
		return
	}
	fmt.Fprintf(out, "%s：新增 %d，更新 %d，停用 %d，未变 %d\n",
		name, result.Created, result.Updated, result.Disabled, result.Unchanged)
}

func selectDatasets(only string) ([]dataset, error) {
	if strings.TrimSpace(only) == "" {
		return datasets, nil
	}
	keys := make(map[string]bool)
	for key := range strings.SplitSeq(only, ",") {
		key = strings.TrimSpace(key)
		if key == "unlocode" {
			key = data.DatasetPorts
		}
		if !slices.ContainsFunc(datasets, func(d dataset) bool { return d.key == key }) {
			return nil, fmt.Errorf("未知数据集 %q，请检查 -only", key)
		}
		if keys[key] {
			return nil, fmt.Errorf("-only 重复指定数据集 %s", key)
		}
		keys[key] = true
	}
	var selected []dataset
	for _, d := range datasets {
		if keys[d.key] {
			selected = append(selected, d)
		}
	}
	return selected, nil
}

func resolveArchive(dir string) (archive, error) {
	dir = resolveSourcePath(dir)
	if dir == "" {
		return archive{files: seeds.FS}, nil
	}
	info, err := os.Stat(dir)
	if err != nil {
		return archive{}, fmt.Errorf("读取种子目录失败: %w", err)
	}
	if !info.IsDir() {
		return archive{}, fmt.Errorf("种子路径 %s 不是目录", dir)
	}
	return archive{files: os.DirFS(dir), dir: dir}, nil
}

func findSnapshotDir() (string, error) {
	for _, root := range []string{".", strings.TrimSpace(os.Getenv("INIT_CWD"))} {
		for _, subdir := range []string{"seeds", filepath.Join("server", "seeds")} {
			path := filepath.Join(root, subdir)
			if info, err := os.Stat(path); err == nil && info.IsDir() {
				return path, nil
			}
		}
	}
	return "", errors.New("未找到可写入快照的种子目录 seeds 或 server/seeds，请指定 -seeds-dir")
}

func resolveSourcePath(source string) string {
	source = strings.TrimSpace(source)
	if source == "" || filepath.IsAbs(source) || isRemote(source) {
		return source
	}
	return filepath.Join(strings.TrimSpace(os.Getenv("INIT_CWD")), source)
}

func isRemote(source string) bool {
	return strings.HasPrefix(source, "http://") || strings.HasPrefix(source, "https://")
}

func (d dataset) resolveInput(archives archive, request input) input {
	request.customSource = request.source.path != ""
	if !request.customSource {
		request.source = archives.file(d.sourceFile)
	}
	if d.chineseFile != "" && request.chineseSource.path == "" && !isRemote(request.source.path) {
		if request.customSource {
			request.chineseSource = seedFile{path: filepath.Join(filepath.Dir(request.source.path), d.chineseFile)}
		} else {
			request.chineseSource = archives.file(d.chineseFile)
		}
	}
	return request
}

func loadDatasets(ctx context.Context, out io.Writer, selected []dataset, archives archive, request input) (*Batch, error) {
	entries := make([]prepared, 0, len(selected))
	for _, d := range selected {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		in := d.resolveInput(archives, request)
		if isRemote(in.source.path) && d.key != data.DatasetAirlines {
			return nil, fmt.Errorf("%s的 -source 必须为本地文件", d.name)
		}
		entry, err := d.load(ctx, out, in)
		if err != nil {
			return nil, fmt.Errorf("%s：%w", d.name, err)
		}
		entries = append(entries, entry)
	}
	return &Batch{archive: archives, datasets: selected, entries: entries}, nil
}
