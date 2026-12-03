package seed

import (
	"bytes"
	"errors"
	"fmt"
	"os"
	"sort"
	"strings"

	"github.com/roncin/roncin-go-admin/server/internal/data"
	"github.com/xuri/excelize/v2"
)

const smdgSource = "SMDG_LCL"

type shippingLineParseSummary struct {
	RawRows         int
	ValidLiners     int
	SkippedEmpty    int
	InvalidCodes    int
	FatalProblems   []string
	SourceHash      string
	ExcelHash       string
	ChineseHash     string
	ChineseNames    int
	ExistingNames   int
	TranslatedNames int
}

func parseShippingLines(filePath, sourceHash string) ([]data.ShippingLineSyncRecord, string, shippingLineParseSummary, error) {
	raw, err := os.ReadFile(filePath)
	if err != nil {
		return nil, "", shippingLineParseSummary{}, err
	}
	return parseShippingLinesExcel(raw, sourceHash)
}

func parseShippingLinesExcel(raw []byte, sourceHash string) ([]data.ShippingLineSyncRecord, string, shippingLineParseSummary, error) {
	summary := shippingLineParseSummary{SourceHash: sourceHash, ExcelHash: sourceHash}
	f, err := excelize.OpenReader(bytes.NewReader(raw))
	if err != nil {
		return nil, "", summary, err
	}
	defer f.Close()

	sheets := f.GetSheetList()
	if len(sheets) == 0 {
		return nil, "", summary, errors.New("工作簿不包含任何工作表")
	}

	targetSheet := sheets[0]
	detectedRelease := targetSheet

	allRows, err := f.GetRows(targetSheet)
	if err != nil {
		return nil, "", summary, fmt.Errorf("读取工作表 %s 失败: %w", targetSheet, err)
	}

	summary.RawRows = len(allRows)
	// 第 9 行（索引 8）是表头，数据从第 10 行（索引 9）开始
	if len(allRows) < 10 {
		return nil, "", summary, errors.New("表格行数不足，未找到有效数据行")
	}

	recordsByCode := make(map[string]data.ShippingLineSyncRecord)
	for i := 9; i < len(allRows); i++ {
		row := allRows[i]
		if len(row) == 0 {
			summary.SkippedEmpty++
			continue
		}
		code := strings.ToUpper(strings.TrimSpace(cell(row, 0)))
		if code == "" {
			summary.SkippedEmpty++
			continue
		}
		if !smdgLinerCodePattern.MatchString(code) {
			summary.InvalidCodes++
			summary.FatalProblems = append(summary.FatalProblems, fmt.Sprintf("第 %d 行船公司代码 %q 不是三位字母或数字", i+1, code))
			continue
		}
		nameEN := strings.TrimSpace(cell(row, 1))
		if nameEN == "" {
			summary.SkippedEmpty++
			continue
		}
		website := strings.TrimSpace(cell(row, 8))
		address := strings.TrimSpace(cell(row, 9))

		country := resolveCountryCode(code, nameEN, address, website)
		alliance := resolveAlliance(code)
		prefixes := resolveContainerPrefixes(code)
		for _, prefix := range prefixes {
			if !prefixPattern.MatchString(prefix) {
				summary.FatalProblems = append(summary.FatalProblems, fmt.Sprintf("船公司 %s 箱号前缀 %q 不符合三位字母加 U/J/Z 的格式", code, prefix))
			}
		}
		trackingURL := resolveTrackingURL(website)

		if existing, exists := recordsByCode[code]; exists {
			summary.FatalProblems = append(summary.FatalProblems, fmt.Sprintf("第 %d 行船公司代码 %s 与已有代码冲突 (%s vs %s)", i+1, code, nameEN, existing.NameEN))
			continue
		}

		recordsByCode[code] = data.ShippingLineSyncRecord{
			SCACCode:          code,
			NameEN:            nameEN,
			CountryCode:       country,
			TrackingURL:       trackingURL,
			Alliance:          alliance,
			ContainerPrefixes: prefixes,
			Enabled:           true,
		}
	}

	rows := make([]data.ShippingLineSyncRecord, 0, len(recordsByCode))
	for _, row := range recordsByCode {
		rows = append(rows, row)
	}
	sort.Slice(rows, func(i, j int) bool { return rows[i].SCACCode < rows[j].SCACCode })
	summary.ValidLiners = len(rows)

	return rows, detectedRelease, summary, nil
}
