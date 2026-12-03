package seed

import (
	"strings"

	"github.com/roncin/roncin-go-admin/server/internal/data"
)

var portChineseColumns = []string{"un_locode", "name_en", "name_zh", "name_kind", "source_ref"}

func attachPortChineseNames(rows []data.PortSyncRecord, raw, sourceRaw []byte, summary *unlocodeParseSummary) ([]data.PortSyncRecord, error) {
	result, coverage, err := joinChineseNames(rows, raw, chineseRules[data.PortSyncRecord]{
		label: "中文 CSV", datasetName: "海港集合", missingPrefix: "海港 ", codeFormat: "UN/LOCODE",
		columns: portChineseColumns, codePattern: unlocodePattern,
		code:      func(row data.PortSyncRecord) string { return row.UNLocode },
		nameEN:    func(row data.PortSyncRecord) string { return row.NameEN },
		validName: validChinesePortName,
		matchIdentity: func(fields []string, row data.PortSyncRecord) error {
			return compareEnglishName(fields[1], row.NameEN)
		},
		setName: func(row *data.PortSyncRecord, name string) { row.NameZH = name },
	})
	if err != nil {
		return nil, err
	}
	summary.ZIPHash = sourceFingerprint(sourceRaw)
	summary.ChineseHash = sourceFingerprint(raw)
	summary.SourceHash = combinedFingerprint("unlocode-zh-v1", summary.ZIPHash, summary.ChineseHash)
	summary.ChineseNames, summary.ExistingNames, summary.TranslatedNames = coverage.total, coverage.existing, coverage.translated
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
