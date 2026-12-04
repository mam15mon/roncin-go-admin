package seed

import (
	"archive/zip"
	"bytes"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"unicode/utf8"

	"github.com/roncin/roncin-go-admin/server/internal/data"
	"golang.org/x/text/encoding/charmap"
)

const unlocodeSource = "UNECE_UNLOCODE"

var (
	unlocodePattern = regexp.MustCompile(`^[A-Z]{2}[A-Z0-9]{3}$`)
	releasePattern  = regexp.MustCompile(`^(\d{4}-[12])\s+`)
	partNames       = []string{"UNLOCODE CodeListPart1.csv", "UNLOCODE CodeListPart2.csv", "UNLOCODE CodeListPart3.csv"}
)

type unlocodeParseSummary struct {
	RawRows               int
	ValidPorts            int
	FilteredNonCommercial int
	NonPorts              int
	CountryHeaders        int
	Aliases               int
	Superseded            int
	InvalidRows           int
	Withdrawn             int
	SourceHash            string
	ZIPHash               string
	ChineseHash           string
	ChineseNames          int
	ExistingNames         int
	TranslatedNames       int
	FatalProblems         []string
}

func readCodeListFiles(raw []byte) (map[string][]byte, string, error) {
	reader, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil {
		return nil, "", err
	}
	wanted := make(map[string]struct{}, len(partNames))
	for _, name := range partNames {
		wanted[name] = struct{}{}
	}
	files := make(map[string][]byte, len(partNames))
	releases := make(map[string]struct{})
	for _, entry := range reader.File {
		base := filepath.Base(strings.ReplaceAll(entry.Name, "\\", "/"))
		matches := releasePattern.FindStringSubmatch(base)
		normalized := releasePattern.ReplaceAllString(base, "")
		if _, exists := wanted[normalized]; !exists {
			continue
		}
		if _, duplicate := files[normalized]; duplicate {
			return nil, "", fmt.Errorf("发布包包含重复文件 %q", normalized)
		}
		content, readErr := readZipEntry(entry)
		if readErr != nil {
			return nil, "", fmt.Errorf("读取 %s: %w", entry.Name, readErr)
		}
		files[normalized] = content
		if len(matches) == 2 {
			releases[matches[1]] = struct{}{}
		}
	}
	for _, name := range partNames {
		if _, exists := files[name]; !exists {
			return nil, "", fmt.Errorf("发布包缺少 %q", name)
		}
	}
	if len(releases) > 1 {
		return nil, "", fmt.Errorf("发布包包含多个版本前缀")
	}
	for release := range releases {
		return files, release, nil
	}
	return files, "", nil
}

func readZipEntry(entry *zip.File) ([]byte, error) {
	reader, err := entry.Open()
	if err != nil {
		return nil, err
	}
	defer reader.Close()
	return io.ReadAll(io.LimitReader(reader, 64<<20))
}

// parseUNLocode 完整解析官方海港身份，商业白名单在装配中文名时应用。
func parseUNLocode(files map[string][]byte, zipRaw []byte) ([]data.PortSyncRecord, unlocodeParseSummary, error) {
	summary := unlocodeParseSummary{ZIPHash: sourceFingerprint(zipRaw)}
	type locationRow struct {
		fileName string
		line     int
		record   []string
		priority int
	}
	locationsByCode := make(map[string]locationRow)
	for _, name := range partNames {
		text, err := decodeCSV(files[name])
		if err != nil {
			return nil, summary, fmt.Errorf("解码 %s: %w", name, err)
		}
		reader := csv.NewReader(strings.NewReader(text))
		reader.FieldsPerRecord = -1
		for line := 1; ; line++ {
			record, readErr := reader.Read()
			if errors.Is(readErr, io.EOF) {
				break
			}
			if readErr != nil {
				return nil, summary, fmt.Errorf("读取 %s 第 %d 行: %w", name, line, readErr)
			}
			summary.RawRows++
			if len(record) < 12 {
				summary.InvalidRows++
				continue
			}
			change := strings.TrimSpace(record[0])
			country := strings.ToUpper(strings.TrimSpace(record[1]))
			location := strings.ToUpper(strings.TrimSpace(record[2]))
			nameEN := strings.TrimSpace(record[3])
			if location == "" && strings.HasPrefix(nameEN, ".") {
				summary.CountryHeaders++
				continue
			}
			if change == "=" {
				summary.Aliases++
				continue
			}
			code := country + location
			if !countryPattern.MatchString(country) || !unlocodePattern.MatchString(code) {
				summary.InvalidRows++
				continue
			}
			priority := changePriority(change)
			if existing, exists := locationsByCode[code]; exists {
				if priority == existing.priority {
					if isPortFunction(record) || isPortFunction(existing.record) {
						summary.FatalProblems = append(summary.FatalProblems, fmt.Sprintf("%s 第 %d 行 UN/LOCODE %s 与 %s 第 %d 行同优先级重复", name, line, code, existing.fileName, existing.line))
					}
					continue
				}
				summary.Superseded++
				if priority < existing.priority {
					continue
				}
			}
			locationsByCode[code] = locationRow{fileName: name, line: line, record: append([]string(nil), record...), priority: priority}
		}
	}
	rowsByCode := make(map[string]data.PortSyncRecord)
	for code, location := range locationsByCode {
		record := location.record
		functionCode := strings.TrimSpace(record[6])
		if len(functionCode) == 0 || functionCode[0] != '1' {
			summary.NonPorts++
			continue
		}
		country := strings.ToUpper(strings.TrimSpace(record[1]))
		nameEN := strings.TrimSpace(record[3])
		if nameEN == "" || len([]rune(nameEN)) > 200 {
			summary.InvalidRows++
			summary.FatalProblems = append(summary.FatalProblems, fmt.Sprintf("%s 第 %d 行港口 %s 名称不符合约束", location.fileName, location.line, code))
			continue
		}
		modes := []string{"SEA"}
		if len(functionCode) > 1 && functionCode[1] == '2' {
			modes = append(modes, "RAIL")
		}
		if len(functionCode) > 2 && functionCode[2] == '3' {
			modes = append(modes, "ROAD")
		}
		enabled := strings.ToUpper(strings.TrimSpace(record[7])) != "XX"
		if !enabled {
			summary.Withdrawn++
		}
		if _, exists := rowsByCode[code]; exists {
			summary.FatalProblems = append(summary.FatalProblems, fmt.Sprintf("有效港口 UN/LOCODE %s 重复", code))
			continue
		}
		rowsByCode[code] = data.PortSyncRecord{UNLocode: code, NameEN: nameEN, CountryCode: country, TransportModes: modes, Enabled: enabled}
	}
	if len(rowsByCode) == 0 {
		return nil, summary, errors.New("未解析到有效海港记录")
	}
	rows := make([]data.PortSyncRecord, 0, len(rowsByCode))
	for _, row := range rowsByCode {
		rows = append(rows, row)
	}
	sort.Slice(rows, func(i, j int) bool { return rows[i].UNLocode < rows[j].UNLocode })
	summary.ValidPorts = len(rows)
	return rows, summary, nil
}

func changePriority(change string) int {
	switch change {
	case "#":
		return 3
	case "+":
		return 2
	case "|", "¦":
		return 1
	default:
		return 0
	}
}

func isPortFunction(record []string) bool {
	if len(record) <= 6 {
		return false
	}
	functionCode := strings.TrimSpace(record[6])
	return len(functionCode) > 0 && functionCode[0] == '1'
}

func decodeCSV(raw []byte) (string, error) {
	if utf8.Valid(raw) {
		return string(raw), nil
	}
	decoded, err := charmap.Windows1252.NewDecoder().Bytes(raw)
	if err != nil {
		return "", err
	}
	return string(decoded), nil
}
