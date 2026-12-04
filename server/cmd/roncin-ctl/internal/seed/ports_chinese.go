package seed

import (
	"bytes"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"slices"
	"sort"
	"strings"
	"unicode/utf8"

	"github.com/roncin/roncin-go-admin/server/internal/data"
)

var portChineseColumns = []string{"un_locode", "name_en", "name_zh", "name_kind", "source_ref"}

// attachPortChineseNames 以中文 CSV 为商业港口白名单，并用 UN/LOCODE 底表校验身份。
func attachPortChineseNames(rows []data.PortSyncRecord, raw, sourceRaw []byte, summary *unlocodeParseSummary) ([]data.PortSyncRecord, error) {
	if !utf8.Valid(raw) {
		return nil, errors.New("商业港口白名单必须使用 UTF-8 编码")
	}
	reader := csv.NewReader(bytes.NewReader(raw))
	reader.FieldsPerRecord = len(portChineseColumns)
	header, err := reader.Read()
	if err != nil {
		return nil, fmt.Errorf("读取商业港口白名单表头: %w", err)
	}
	if !slices.Equal(header, portChineseColumns) {
		return nil, fmt.Errorf("商业港口白名单表头必须为 %s", strings.Join(portChineseColumns, ","))
	}
	byCode := make(map[string]data.PortSyncRecord, len(rows))
	for _, row := range rows {
		byCode[row.UNLocode] = row
	}
	var result []data.PortSyncRecord
	seen := make(map[string]bool)
	var existing, translated int
	for {
		fields, err := reader.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("读取商业港口白名单失败: %w", err)
		}
		line, _ := reader.FieldPos(0)
		code, nameEN, nameZH, kind, source := fields[0], fields[1], fields[2], fields[3], fields[4]
		if !unlocodePattern.MatchString(code) {
			return nil, fmt.Errorf("商业港口白名单第 %d 行代码 %q 不符合 UN/LOCODE 格式", line, code)
		}
		row, found := byCode[code]
		if !found {
			return nil, fmt.Errorf("商业港口白名单第 %d 行代码 %s 不属于当前海港集合", line, code)
		}
		if seen[code] {
			return nil, fmt.Errorf("商业港口白名单第 %d 行代码 %s 重复", line, code)
		}
		if err := compareEnglishName(nameEN, row.NameEN); err != nil {
			return nil, fmt.Errorf("商业港口白名单第 %d 行代码 %s %w", line, code, err)
		}
		if !validChinesePortName(nameZH, code) {
			return nil, fmt.Errorf("商业港口白名单第 %d 行代码 %s 中文名无效", line, code)
		}
		if strings.TrimSpace(source) == "" {
			return nil, fmt.Errorf("商业港口白名单第 %d 行代码 %s 来源说明为空", line, code)
		}
		switch kind {
		case "existing":
			existing++
		case "translated":
			translated++
		default:
			return nil, fmt.Errorf("商业港口白名单第 %d 行代码 %s 名称类别 %q 非法，仅允许 existing/translated", line, code, kind)
		}
		seen[code] = true
		row.NameZH = nameZH
		result = append(result, row)
	}
	if len(result) == 0 {
		return nil, errors.New("商业港口白名单没有港口记录")
	}
	sort.Slice(result, func(i, j int) bool { return result[i].UNLocode < result[j].UNLocode })
	summary.FilteredNonCommercial = len(rows) - len(result)
	summary.ValidPorts = len(result)
	summary.ZIPHash = sourceFingerprint(sourceRaw)
	summary.ChineseHash = sourceFingerprint(raw)
	summary.SourceHash = combinedFingerprint("unlocode-zh-v1", summary.ZIPHash, summary.ChineseHash)
	summary.ChineseNames, summary.ExistingNames, summary.TranslatedNames = len(result), existing, translated
	return result, nil
}

func validChinesePortName(name, code string) bool {
	if !isChineseNameText(name) || strings.Contains(name, code) {
		return false
	}
	switch name {
	case "未知港口", "港", "港口", "码头", "港区":
		return false
	}
	// 原文仅加“港”不能构成中文地名；真实码头编号（如 B12码头）仍可保留。
	chinese := hanText(name)
	return chinese != "" && chinese != "港" && chinese != "港口"
}
