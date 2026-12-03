package seed

import (
	"strings"

	"github.com/roncin/roncin-go-admin/server/internal/data"
)

var airlineChineseColumns = []string{"iata_code", "name_en", "name_zh", "name_kind", "source_ref"}

func attachAirlineChineseNames(rows []data.AirlineSyncRecord, raw, sourceRaw []byte, summary *airlineParseSummary) ([]data.AirlineSyncRecord, error) {
	result, coverage, err := joinChineseNames(rows, raw, chineseRules[data.AirlineSyncRecord]{
		label: "中文 CSV", datasetName: "航司集合", missingPrefix: "航司 ", codeFormat: "IATA",
		columns: airlineChineseColumns, codePattern: airlineIATAPattern,
		code:      func(row data.AirlineSyncRecord) string { return row.IATACode },
		nameEN:    func(row data.AirlineSyncRecord) string { return row.NameEN },
		validName: validChineseAirlineName,
		matchIdentity: func(fields []string, row data.AirlineSyncRecord) error {
			return compareEnglishName(fields[1], row.NameEN)
		},
		setName: func(row *data.AirlineSyncRecord, name string) { row.NameZH = &name },
	})
	if err != nil {
		return nil, err
	}
	summary.RawHash = sourceFingerprint(sourceRaw)
	summary.ChineseHash = sourceFingerprint(raw)
	summary.SourceHash = combinedFingerprint("airlines-zh-v1", summary.RawHash, summary.ChineseHash)
	summary.EnrichedChinese, summary.ExistingNames, summary.TranslatedNames = coverage.total, coverage.existing, coverage.translated
	return result, nil
}

func validChineseAirlineName(name, code string) bool {
	if !isChineseNameText(name) || strings.Contains(name, code) {
		return false
	}
	switch name {
	case "未知航空公司":
		return false
	}
	chinese := hanText(name)
	switch chinese {
	case "", "航空", "航空公司", "航空集团", "航空运输", "航空服务", "货运", "货运航空", "货运航空公司":
		return false
	}
	return true
}
