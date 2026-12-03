package seed

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"path/filepath"
	"strings"
	"unicode"

	seeddata "github.com/roncin/roncin-go-admin/server/cmd/roncin-seed/internal/data"
	"github.com/roncin/roncin-go-admin/server/internal/data"
	"golang.org/x/text/width"
)

func runStatus(ctx context.Context, args []string, out, stderr io.Writer) error {
	flags := flag.NewFlagSet("roncin-seed status", flag.ContinueOnError)
	flags.SetOutput(stderr)
	dir := flags.String("seeds-dir", "", "种子目录，默认探测 seeds 或 server/seeds")
	if err := parseFlags(flags, args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return nil
		}
		return err
	}
	seedsDir, err := resolveSeedsDir(*dir)
	if err != nil {
		return err
	}
	entries, err := loadDatasets(ctx, io.Discard, datasets, seedsDir, input{})
	if err != nil {
		return err
	}
	store, cleanup, err := seeddata.OpenStore()
	if err != nil {
		return fmt.Errorf("初始化同步存储失败: %w", err)
	}
	defer cleanup()
	statuses, err := store.ReadStatus(ctx)
	if err != nil {
		return err
	}
	var directoryArg string
	if strings.TrimSpace(*dir) != "" {
		path, err := filepath.Abs(seedsDir)
		if err != nil {
			return err
		}
		directoryArg = " -seeds-dir '" + strings.ReplaceAll(path, "'", "'\"'\"'") + "'"
	}
	return printStatuses(out, entries, statuses, directoryArg)
}

func datasetState(local prepared, status seeddata.DatasetStatus) (label string, force bool) {
	switch {
	case status.LastSyncedAt == nil:
		return "未同步", false
	case status.LastSource != local.source || status.LastHash != local.hash:
		return "待更新", false
	case status.DatasetKey == data.DatasetShippingAgents && (status.RecordedCount <= 0 || status.SourceCount < status.RecordedCount),
		status.DatasetKey != data.DatasetShippingAgents && status.SourceCount != status.RecordedCount:
		return "计数漂移", false
	case status.LastVersion != local.version:
		return "待更新", true
	default:
		return "最新", false
	}
}

func printStatuses(out io.Writer, entries []prepared, statuses []seeddata.DatasetStatus, directoryArg string) error {
	byKey := make(map[string]seeddata.DatasetStatus, len(statuses))
	for _, status := range statuses {
		byKey[status.DatasetKey] = status
	}
	table := [][]string{{"数据集", "库内总数", "启用数", "本地版本", "上次版本", "上次同步时间", "状态"}}
	var pending, force []string
	for i, d := range datasets {
		status, ok := byKey[d.key]
		if !ok {
			return fmt.Errorf("数据库状态缺少数据集 %s", d.key)
		}
		entry := entries[i]
		timestamp := "-"
		if status.LastSyncedAt != nil {
			timestamp = status.LastSyncedAt.Local().Format("2006-01-02 15:04:05 MST")
		}
		label, needsForce := datasetState(entry, status)
		table = append(table, []string{d.name, fmt.Sprint(status.TotalCount), fmt.Sprint(status.EnabledCount),
			entry.version, versionOr(status.LastVersion, "-"), timestamp, label})
		switch {
		case needsForce:
			force = append(force, d.key)
		case label != "最新":
			pending = append(pending, d.key)
		}
	}
	printTable(out, table)
	if len(pending) > 0 {
		fmt.Fprintf(out, "\n建议执行 roncin-seed sync%s -only %s -apply\n", directoryArg, strings.Join(pending, ","))
	}
	if len(force) > 0 {
		fmt.Fprintf(out, "\n版本不同而哈希相同，建议执行 roncin-seed sync%s -only %s -apply -force\n", directoryArg, strings.Join(force, ","))
	}
	return nil
}

func printTable(out io.Writer, rows [][]string) {
	spans := make([]int, len(rows[0]))
	for _, row := range rows {
		for i, value := range row {
			spans[i] = max(spans[i], displayWidth(value))
		}
	}
	for _, row := range rows {
		for i, value := range row {
			if i == len(row)-1 {
				fmt.Fprintln(out, value)
				break
			}
			fmt.Fprint(out, value, strings.Repeat(" ", spans[i]-displayWidth(value)+2))
		}
	}
}

func displayWidth(s string) int {
	n := 0
	for _, r := range s {
		if unicode.IsMark(r) {
			continue
		}
		switch width.LookupRune(r).Kind() {
		case width.EastAsianWide, width.EastAsianFullwidth:
			n += 2
		default:
			n++
		}
	}
	return n
}
