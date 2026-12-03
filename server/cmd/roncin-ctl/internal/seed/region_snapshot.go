package seed

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/roncin/roncin-go-admin/server/internal/data"
)

const regionSnapshotFile = "china-regions.json"

type regionSnapshot struct {
	Source        string              `json:"source"`
	SourceVersion string              `json:"sourceVersion"`
	GeneratedAt   time.Time           `json:"generatedAt"`
	Count         int                 `json:"count"`
	Rows          []regionSnapshotRow `json:"rows"`
}

type regionSnapshotRow struct {
	Code       string  `json:"code"`
	Name       string  `json:"name"`
	Level      int     `json:"level"`
	ParentCode *string `json:"parentCode"`
	RegionType *string `json:"regionType"`
}

func loadRegions(ctx context.Context, out io.Writer, in input) (prepared, error) {
	var raw []byte
	var err error
	if in.fetchRegions {
		client := &http.Client{Timeout: requestTimeout}
		version := versionOr(in.release, defaultTable)
		rows, fetchErr := fetchRegions(ctx, client, fetchOptions{TableName: defaultTable, SourceVersion: version})
		if fetchErr != nil {
			return prepared{}, fmt.Errorf("抓取行政区划失败: %w", fetchErr)
		}
		raw, err = marshalRegionSnapshot(rows, version, time.Now())
	} else {
		raw, err = in.source.read()
	}
	if err != nil {
		return prepared{}, fmt.Errorf("准备行政区划快照失败: %w", err)
	}
	rows, version, err := parseRegionSnapshot(raw)
	if err != nil {
		return prepared{}, err
	}
	version = versionOr(in.release, version)
	for i := range rows {
		rows[i].SourceVersion = version
	}
	if in.snapshotPath != "" {
		if err := writeRegionSnapshot(in.snapshotPath, raw); err != nil {
			return prepared{}, fmt.Errorf("写出行政区划快照失败: %w", err)
		}
		fmt.Fprintf(out, "已更新行政区划快照：%s\n", in.snapshotPath)
	}
	hash := sourceFingerprint(raw)
	from := in.source.String()
	if in.fetchRegions {
		from = mcaRegionsURL
	}
	provinces, cities, districts := countLevels(rows)
	fmt.Fprintf(out, "行政区划数据源：%s，版本：%s，SHA-256：%s\n", from, version, hash)
	fmt.Fprintf(out, "省级 %d，市级 %d，区县级 %d，共 %d 条\n", provinces, cities, districts, len(rows))
	return prepare(mcaSource, version, hash, rows, (*data.IndustryReferenceSyncStore).ApplyAdministrativeRegionsWithMeta), nil
}

func parseRegionSnapshot(raw []byte) ([]regionRow, string, error) {
	var snapshot regionSnapshot
	if !utf8.Valid(raw) {
		return nil, "", errors.New("行政区划快照必须使用 UTF-8 编码")
	}
	if err := json.Unmarshal(raw, &snapshot); err != nil {
		return nil, "", fmt.Errorf("解析行政区划快照失败: %w", err)
	}
	if snapshot.Source != mcaSource {
		return nil, "", fmt.Errorf("行政区划快照 source 必须为 %s", mcaSource)
	}
	if snapshot.SourceVersion == "" || snapshot.SourceVersion != strings.TrimSpace(snapshot.SourceVersion) || utf8.RuneCountInString(snapshot.SourceVersion) > 100 {
		return nil, "", errors.New("行政区划快照 sourceVersion 必须为 1—100 字且无首尾空格")
	}
	if snapshot.Count <= 0 || snapshot.Count != len(snapshot.Rows) {
		return nil, "", fmt.Errorf("行政区划快照 count 必须为正且等于 rows 数量（实际 %d 与 %d）", snapshot.Count, len(snapshot.Rows))
	}
	rows := make([]regionRow, 0, snapshot.Count)
	seen := make(map[string]bool, snapshot.Count)
	for i, row := range snapshot.Rows {
		if !regionCodePattern.MatchString(row.Code) {
			return nil, "", fmt.Errorf("行政区划快照第 %d 条 code %q 必须为 12 位数字", i+1, row.Code)
		}
		if seen[row.Code] {
			return nil, "", fmt.Errorf("行政区划快照 code %s 重复", row.Code)
		}
		if row.Level < 1 || row.Level > 3 {
			return nil, "", fmt.Errorf("行政区划快照 code %s 的 level 必须为 1—3", row.Code)
		}
		if strings.TrimSpace(row.Name) == "" {
			return nil, "", fmt.Errorf("行政区划快照 code %s 的 name 不能为空", row.Code)
		}
		if row.ParentCode != nil && !regionCodePattern.MatchString(*row.ParentCode) {
			return nil, "", fmt.Errorf("行政区划快照 code %s 的 parentCode 必须为 12 位数字或 null", row.Code)
		}
		seen[row.Code] = true
		rows = append(rows, regionRow{
			Code: row.Code, Name: row.Name, Level: row.Level, ParentCode: row.ParentCode,
			RegionType: row.RegionType, SourceVersion: snapshot.SourceVersion,
		})
	}
	if !slices.IsSortedFunc(rows, byRegionCode) {
		return nil, "", errors.New("行政区划快照 rows 必须按 code 升序排列")
	}
	return rows, snapshot.SourceVersion, nil
}

func byRegionCode(a, b regionRow) int {
	return cmp.Compare(a.Code, b.Code)
}

func marshalRegionSnapshot(rows []regionRow, version string, now time.Time) ([]byte, error) {
	sorted := slices.Clone(rows)
	slices.SortFunc(sorted, byRegionCode)
	snapshot := regionSnapshot{
		Source: mcaSource, SourceVersion: version, GeneratedAt: now.UTC().Truncate(time.Second),
		Count: len(sorted), Rows: make([]regionSnapshotRow, 0, len(sorted)),
	}
	for _, row := range sorted {
		snapshot.Rows = append(snapshot.Rows, regionSnapshotRow{
			Code: row.Code, Name: row.Name, Level: row.Level, ParentCode: row.ParentCode, RegionType: row.RegionType,
		})
	}
	raw, err := json.MarshalIndent(snapshot, "", "  ")
	if err != nil {
		return nil, err
	}
	return append(raw, '\n'), nil
}

// 同目录内替换快照，写入失败时保留此前的完整归档。
func writeRegionSnapshot(path string, raw []byte) error {
	file, err := os.CreateTemp(filepath.Dir(path), ".china-regions-*.json")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	_, writeErr := file.Write(raw)
	if err := errors.Join(writeErr, file.Chmod(0644), file.Close()); err != nil {
		return err
	}
	return os.Rename(file.Name(), path)
}
