package seed

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strings"

	"github.com/roncin/roncin-go-admin/server/internal/data"
)

func loadShippingAgents(_ context.Context, out io.Writer, in input) (prepared, error) {
	raw, err := in.source.read()
	if err != nil {
		return prepared{}, fmt.Errorf("读取船代快照失败: %w", err)
	}
	rows, err := parseShippingAgentSnapshot(raw)
	if err != nil {
		return prepared{}, err
	}
	version, hash := versionOr(in.release, "2026-10-27"), sourceFingerprint(raw)
	fmt.Fprintf(out, "船代来源快照：%s，记录 %d 条，版本：%s，SHA-256：%s\n", in.source, len(rows), version, hash)
	return prepared{
		source: data.ShippingAgentSnapshotSource, version: version, hash: hash,
		apply: func(ctx context.Context, store *data.IndustryReferenceSyncStore, options data.IndustryReferenceSyncOptions) (data.IndustryReferenceSyncResult, error) {
			return store.ApplyShippingAgentsWithMeta(ctx, version, hash, rows, options)
		},
	}, nil
}

func loadShippingLines(_ context.Context, out io.Writer, in input) (prepared, error) {
	raw, err := in.source.read()
	if err != nil {
		return prepared{}, fmt.Errorf("读取 SMDG 船公司数据文件失败: %w", err)
	}
	rows, detectedVersion, summary, err := parseShippingLinesExcel(raw, sourceFingerprint(raw))
	if err != nil {
		return prepared{}, fmt.Errorf("解析 SMDG 船公司数据失败: %w", err)
	}
	if err := sourceProblems(summary.FatalProblems); err != nil {
		return prepared{}, err
	}
	chineseRaw, err := readChinese(in.chineseSource)
	if err != nil {
		return prepared{}, err
	}
	rows, err = attachShippingLineChineseNames(rows, chineseRaw, &summary)
	if err != nil {
		return prepared{}, fmt.Errorf("校验船公司中文对照失败: %w", err)
	}
	version := versionOr(in.release, versionOr(detectedVersion, "SMDG-LCL"))
	printSources(out, in, version, summary.SourceHash, summary.ExcelHash, summary.ChineseHash)
	printCoverage(out, summary.ChineseNames, summary.ValidLiners, summary.ExistingNames, summary.TranslatedNames)
	fmt.Fprintf(out, "原始行 %d，有效船公司 %d，空行跳过 %d，非法代码 %d\n", summary.RawRows, summary.ValidLiners, summary.SkippedEmpty, summary.InvalidCodes)
	return prepare(smdgSource, version, summary.SourceHash, rows, (*data.IndustryReferenceSyncStore).ApplyShippingLinesWithMeta), nil
}

func loadPorts(_ context.Context, out io.Writer, in input) (prepared, error) {
	raw, err := in.source.read()
	if err != nil {
		return prepared{}, fmt.Errorf("读取 UN/LOCODE 发布包失败: %w", err)
	}
	files, detectedVersion, err := readCodeListFiles(raw)
	if err != nil {
		return prepared{}, fmt.Errorf("解析 UN/LOCODE 发布包失败: %w", err)
	}
	version := versionOr(in.release, detectedVersion)
	if version == "" {
		return prepared{}, errors.New("缺少 UN/LOCODE 版本：发布包文件名不含版本前缀，请显式传 -release")
	}
	rows, summary, err := parseUNLocode(files, raw)
	if err != nil {
		return prepared{}, fmt.Errorf("解析 UN/LOCODE 数据失败: %w", err)
	}
	if err := sourceProblems(summary.FatalProblems); err != nil {
		return prepared{}, err
	}
	chineseRaw, err := readChinese(in.chineseSource)
	if err != nil {
		return prepared{}, err
	}
	rows, err = attachPortChineseNames(rows, chineseRaw, raw, &summary)
	if err != nil {
		return prepared{}, fmt.Errorf("校验港口中文对照失败: %w", err)
	}
	printSources(out, in, version, summary.SourceHash, summary.ZIPHash, summary.ChineseHash)
	printCoverage(out, summary.ChineseNames, summary.ValidPorts, summary.ExistingNames, summary.TranslatedNames)
	fmt.Fprintf(out, "原始行 %d，有效海港 %d，非海港 %d，国家标题 %d，别名 %d，变更覆盖 %d，无效行 %d，撤销港口 %d\n",
		summary.RawRows, summary.ValidPorts, summary.NonPorts, summary.CountryHeaders, summary.Aliases, summary.Superseded, summary.InvalidRows, summary.Withdrawn)
	return prepare(unlocodeSource, version, summary.SourceHash, rows, (*data.IndustryReferenceSyncStore).ApplyPorts), nil
}

func loadAirlines(ctx context.Context, out io.Writer, in input) (prepared, error) {
	if in.chineseSource.path == "" {
		return prepared{}, errors.New("缺少航司中文对照路径：远程源须显式指定 -chinese-source")
	}
	var raw []byte
	var err error
	if isRemote(in.source.path) {
		raw, err = fetchAirlineSource(ctx, in.source.path)
	} else {
		raw, err = in.source.read()
	}
	if err != nil {
		return prepared{}, fmt.Errorf("读取 OpenFlights 航司数据失败: %w", err)
	}
	rows, summary, err := parseAirlines(raw, sourceFingerprint(raw))
	if err != nil {
		return prepared{}, fmt.Errorf("解析 OpenFlights 航司数据失败: %w", err)
	}
	chineseRaw, err := readChinese(in.chineseSource)
	if err != nil {
		return prepared{}, err
	}
	rows, err = attachAirlineChineseNames(rows, chineseRaw, raw, &summary)
	if err != nil {
		return prepared{}, fmt.Errorf("校验航司中文对照失败: %w", err)
	}
	version := versionOr(in.release, "OpenFlights")
	printSources(out, in, version, summary.SourceHash, summary.RawHash, summary.ChineseHash)
	printCoverage(out, summary.EnrichedChinese, summary.ValidAirlines, summary.ExistingNames, summary.TranslatedNames)
	fmt.Fprintf(out, "原始行 %d，有效航司 %d（运单前缀 %d，全货机 %d），非活跃跳过 %d，无效跳过 %d\n",
		summary.RawRows, summary.ValidAirlines, summary.EnrichedAWB, summary.CargoOnly, summary.SkippedInactive, summary.SkippedInvalid)
	return prepare(openFlightsSource, version, summary.SourceHash, rows, (*data.IndustryReferenceSyncStore).ApplyAirlines), nil
}

func loadAirports(_ context.Context, out io.Writer, in input) (prepared, error) {
	raw, err := in.source.read()
	if err != nil {
		return prepared{}, fmt.Errorf("读取 OurAirports 数据失败: %w", err)
	}
	rows, summary, err := parseAirports(raw)
	if err != nil {
		return prepared{}, fmt.Errorf("解析 OurAirports 数据失败: %w", err)
	}
	if err := sourceProblems(summary.FatalProblems); err != nil {
		return prepared{}, err
	}
	chineseRaw, err := readChinese(in.chineseSource)
	if err != nil {
		return prepared{}, err
	}
	rows, err = attachAirportChineseNames(rows, chineseRaw, raw, &summary)
	if err != nil {
		return prepared{}, fmt.Errorf("校验机场中文对照失败: %w", err)
	}
	defaultVersion := archivedAirportRelease
	if in.customSource {
		defaultVersion = "sha256:" + summary.AirportsHash[:12]
	}
	version := versionOr(in.release, defaultVersion)
	printSources(out, in, version, summary.SourceHash, summary.AirportsHash, summary.ChineseHash)
	printCoverage(out, summary.ChineseNames, summary.ValidRows, summary.ExistingNames, summary.TranslatedNames)
	fmt.Fprintf(out, "原始行 %d，有效机场 %d，无有效 IATA 跳过 %d，非法 ICAO %d，关闭机场 %d\n",
		summary.RawRows, summary.ValidRows, summary.SkippedIATA, summary.InvalidICAO, summary.Closed)
	return prepare(ourAirportsSource, version, summary.SourceHash, rows, (*data.IndustryReferenceSyncStore).ApplyAirports), nil
}

func prepare[T any](source, version, hash string, rows []T,
	method func(*data.IndustryReferenceSyncStore, context.Context, string, string, string, []T, ...data.IndustryReferenceSyncOptions) (data.IndustryReferenceSyncResult, error),
) prepared {
	return prepared{
		source: source, version: version, hash: hash,
		apply: func(ctx context.Context, store *data.IndustryReferenceSyncStore, options data.IndustryReferenceSyncOptions) (data.IndustryReferenceSyncResult, error) {
			return method(store, ctx, source, version, hash, rows, options)
		},
	}
}

func versionOr(version, detected string) string {
	if version != "" {
		return version
	}
	return detected
}

func readChinese(file seedFile) ([]byte, error) {
	raw, err := file.read()
	if err != nil {
		return nil, fmt.Errorf("读取中文对照失败: %w", err)
	}
	return raw, nil
}

func sourceProblems(problems []string) error {
	if len(problems) == 0 {
		return nil
	}
	return fmt.Errorf("源文件存在 %d 条致命冲突：\n%s", len(problems), strings.Join(problems[:min(10, len(problems))], "\n"))
}

func printSources(out io.Writer, in input, version, hash, sourceHash, chineseHash string) {
	fmt.Fprintf(out, "数据源：%s，SHA-256：%s\n中文对照：%s，SHA-256：%s\n版本：%s，联合 SHA-256：%s\n",
		in.source, sourceHash, in.chineseSource, chineseHash, version, hash)
}

func printCoverage(out io.Writer, covered, total, existing, translated int) {
	fmt.Fprintf(out, "中文覆盖 %d/%d（已有 %d，编制 %d）\n", covered, total, existing, translated)
}
