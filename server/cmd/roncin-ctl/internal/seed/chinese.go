package seed

import (
	"bytes"
	"crypto/sha256"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

type chineseRules[T any] struct {
	label, datasetName, codeFormat, missingPrefix string
	columns                                       []string
	codePattern                                   *regexp.Regexp
	code, nameEN                                  func(T) string
	validName                                     func(name, code string) bool
	matchIdentity                                 func([]string, T) error
	setName                                       func(*T, string)
}

type chineseCoverage struct {
	total, existing, translated int
}

// joinChineseNames 校验底表全覆盖，再返回带中文名的副本。身份字段与占位词由数据集各自定义。
func joinChineseNames[T any](rows []T, raw []byte, rules chineseRules[T]) ([]T, chineseCoverage, error) {
	var coverage chineseCoverage
	if !utf8.Valid(raw) {
		return nil, coverage, fmt.Errorf("%s必须使用 UTF-8 编码", rules.label)
	}
	reader := csv.NewReader(bytes.NewReader(raw))
	reader.FieldsPerRecord = len(rules.columns)
	header, err := reader.Read()
	if err != nil {
		return nil, coverage, fmt.Errorf("读取%s表头: %w", rules.label, err)
	}
	if !slices.Equal(header, rules.columns) {
		return nil, coverage, fmt.Errorf("%s表头必须为 %s", rules.label, strings.Join(rules.columns, ","))
	}
	indices := make(map[string]int, len(rows))
	for i, row := range rows {
		indices[rules.code(row)] = i
	}
	result := slices.Clone(rows)
	seen := make(map[string]bool, len(rows))
	for {
		fields, err := reader.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, coverage, fmt.Errorf("读取%s失败: %w", rules.label, err)
		}
		line, _ := reader.FieldPos(0)
		code := fields[0]
		validCode := rules.codePattern.MatchString(code)
		if !validCode && rules.codeFormat != "" {
			return nil, coverage, fmt.Errorf("%s第 %d 行代码 %q 不符合 %s 格式", rules.label, line, code, rules.codeFormat)
		}
		index, found := indices[code]
		if !found || !validCode {
			return nil, coverage, fmt.Errorf("%s第 %d 行代码 %s 不属于当前%s", rules.label, line, code, rules.datasetName)
		}
		if seen[code] {
			return nil, coverage, fmt.Errorf("%s第 %d 行代码 %s 重复", rules.label, line, code)
		}
		if err := rules.matchIdentity(fields, rows[index]); err != nil {
			return nil, coverage, fmt.Errorf("%s第 %d 行代码 %s %w", rules.label, line, code, err)
		}
		name, kind, source := fields[len(fields)-3], fields[len(fields)-2], fields[len(fields)-1]
		if !rules.validName(name, code) {
			return nil, coverage, fmt.Errorf("%s第 %d 行代码 %s 中文名无效", rules.label, line, code)
		}
		if strings.TrimSpace(source) == "" {
			return nil, coverage, fmt.Errorf("%s第 %d 行代码 %s 来源说明为空", rules.label, line, code)
		}
		switch kind {
		case "existing":
			coverage.existing++
		case "translated":
			coverage.translated++
		default:
			return nil, coverage, fmt.Errorf("%s第 %d 行代码 %s 名称类别 %q 非法，仅允许 existing/translated", rules.label, line, code, kind)
		}
		seen[code] = true
		rules.setName(&result[index], name)
	}
	for _, row := range rows {
		code := rules.code(row)
		if !seen[code] {
			return nil, coverage, fmt.Errorf("%s缺少%s%s（%s），已覆盖 %d/%d", rules.label, rules.missingPrefix, code, rules.nameEN(row), len(seen), len(rows))
		}
	}
	coverage.total = len(seen)
	return result, coverage, nil
}

func compareEnglishName(nameEN, expected string) error {
	if nameEN != expected {
		return fmt.Errorf("英文身份不一致：对照 %q，底表 %q", nameEN, expected)
	}
	return nil
}

func isChineseNameText(name string) bool {
	if name == "" || name != strings.TrimSpace(name) || utf8.RuneCountInString(name) > 200 {
		return false
	}
	switch name {
	case "未知", "待翻译", "待补充", "暂无", "无中文名", "未命名":
		return false
	}
	return true
}

func hanText(name string) string {
	return strings.Map(func(r rune) rune {
		if unicode.Is(unicode.Han, r) {
			return r
		}
		return -1
	}, name)
}

func sourceFingerprint(raw []byte) string {
	return fmt.Sprintf("%x", sha256.Sum256(raw))
}

// 固定版本标记和两个定长摘要保留来源边界，任一输入文件变化都会改变联合摘要。
func combinedFingerprint(format, sourceHash, chineseHash string) string {
	return sourceFingerprint([]byte(format + "\n" + sourceHash + "\n" + chineseHash + "\n"))
}
