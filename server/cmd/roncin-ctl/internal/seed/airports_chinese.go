package seed

import (
	"errors"
	"strings"

	"github.com/roncin/roncin-go-admin/server/internal/data"
)

var airportChineseColumns = []string{"iata_code", "icao_code", "country_code", "name_en", "city_name_en", "name_zh", "name_kind", "source_ref"}

func attachAirportChineseNames(rows []data.AirportSyncRecord, raw, sourceRaw []byte, summary *airportParseSummary) ([]data.AirportSyncRecord, error) {
	result, coverage, err := joinChineseNames(rows, raw, chineseRules[data.AirportSyncRecord]{
		label: "机场中文 CSV", datasetName: "商业机场集合", missingPrefix: "机场 ", codeFormat: "IATA",
		columns: airportChineseColumns, codePattern: airportIATAPattern,
		code:      func(row data.AirportSyncRecord) string { return row.IATACode },
		nameEN:    func(row data.AirportSyncRecord) string { return row.NameEN },
		validName: validChineseAirportName,
		matchIdentity: func(fields []string, row data.AirportSyncRecord) error {
			var icao, city string
			if row.ICAOCode != nil {
				icao = *row.ICAOCode
			}
			if row.CityNameEN != nil {
				city = *row.CityNameEN
			}
			if fields[1] != icao || fields[2] != row.CountryCode || fields[3] != row.NameEN || fields[4] != city {
				return errors.New("的 ICAO、国家、英文名称或城市身份与底表不一致")
			}
			return nil
		},
		setName: func(row *data.AirportSyncRecord, name string) { row.NameZH = name },
	})
	if err != nil {
		return nil, err
	}
	summary.AirportsHash = sourceFingerprint(sourceRaw)
	summary.ChineseHash = sourceFingerprint(raw)
	summary.SourceHash = combinedFingerprint("ourairports-zh-v1", summary.AirportsHash, summary.ChineseHash)
	summary.ChineseNames, summary.ExistingNames, summary.TranslatedNames = coverage.total, coverage.existing, coverage.translated
	return result, nil
}

func validChineseAirportName(name, code string) bool {
	if !isChineseNameText(name) || strings.Contains(name, code) {
		return false
	}
	switch name {
	case "未知机场":
		return false
	}
	chinese := hanText(name)
	// 设施后缀按长到短剔除；仅有英文专名加类型不算中文名，名称内部的专名不删除。
	for _, generic := range []string{
		"海军陆战队航空站",
		"陆军直升机场", "水上飞机航站", "水上飞机基地", "直升机停机坪", "军民合用机场",
		"海军航空站", "国际航空站",
		"国际机场", "直升机场", "水上机场", "地区机场", "市立机场", "简易机场", "军用机场", "空军基地", "海军基地", "航空基地",
		"航空站", "停机坪", "飞机场",
		"机场", "基地",
	} {
		chinese = strings.TrimSuffix(chinese, generic)
	}
	return chinese != ""
}
