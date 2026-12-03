package seed

import (
	"strings"

	"github.com/roncin/roncin-go-admin/server/internal/data"
)

var shippingLineChineseColumns = []string{"smdg_code", "name_en", "name_zh", "name_kind", "source_ref"}

func attachShippingLineChineseNames(rows []data.ShippingLineSyncRecord, raw []byte, summary *shippingLineParseSummary) ([]data.ShippingLineSyncRecord, error) {
	result, coverage, err := joinChineseNames(rows, raw, chineseRules[data.ShippingLineSyncRecord]{
		label: "船公司中文表", datasetName: "底表", missingPrefix: " ", codeFormat: "",
		columns: shippingLineChineseColumns, codePattern: smdgLinerCodePattern,
		code:      func(row data.ShippingLineSyncRecord) string { return row.SCACCode },
		nameEN:    func(row data.ShippingLineSyncRecord) string { return row.NameEN },
		validName: validChineseShippingLineName,
		matchIdentity: func(fields []string, row data.ShippingLineSyncRecord) error {
			return compareEnglishName(strings.Join(strings.Fields(fields[1]), " "), strings.Join(strings.Fields(row.NameEN), " "))
		},
		setName: func(row *data.ShippingLineSyncRecord, name string) { row.NameZH = name },
	})
	if err != nil {
		return nil, err
	}
	summary.ChineseHash = sourceFingerprint(raw)
	summary.SourceHash = combinedFingerprint("shipping-lines-zh-v1", summary.ExcelHash, summary.ChineseHash)
	summary.ChineseNames, summary.ExistingNames, summary.TranslatedNames = coverage.total, coverage.existing, coverage.translated
	return result, nil
}

func validChineseShippingLineName(name, _ string) bool {
	if !isChineseNameText(name) {
		return false
	}
	switch name {
	case "未知船公司", "船公司", "航运", "船务":
		return false
	}
	return hanText(name) != ""
}
