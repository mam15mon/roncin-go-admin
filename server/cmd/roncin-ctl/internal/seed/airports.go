package seed

import (
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"regexp"
	"sort"
	"strings"

	"github.com/roncin/roncin-go-admin/server/internal/data"
)

const (
	ourAirportsSource      = "OURAIRPORTS"
	archivedAirportRelease = "2026-10-27"
)

var (
	airportIATAPattern = regexp.MustCompile(`^[A-Z]{3}$`)
	airportICAOPattern = regexp.MustCompile(`^[A-Z0-9]{4}$`)
)

type airportParseSummary struct {
	RawRows              int
	ValidRows            int
	SkippedIATA          int
	SkippedNonCommercial int
	InvalidICAO          int
	Closed               int
	SourceHash           string
	AirportsHash         string
	ChineseHash          string
	ChineseNames         int
	ExistingNames        int
	TranslatedNames      int
	FatalProblems        []string
}

func parseAirports(raw []byte) ([]data.AirportSyncRecord, airportParseSummary, error) {
	summary := airportParseSummary{SourceHash: sourceFingerprint(raw)}
	reader := csv.NewReader(strings.NewReader(string(raw)))
	reader.FieldsPerRecord = -1
	header, err := reader.Read()
	if err != nil {
		return nil, summary, fmt.Errorf("读取 CSV 表头: %w", err)
	}
	indexes, err := requiredIndexes(header, "iata_code", "gps_code", "name", "municipality", "iso_country", "type", "scheduled_service")
	if err != nil {
		return nil, summary, err
	}
	rowsByIATA := make(map[string]data.AirportSyncRecord)
	icaoOwners := make(map[string]string)
	for line := 2; ; line++ {
		record, readErr := reader.Read()
		if errors.Is(readErr, io.EOF) {
			break
		}
		if readErr != nil {
			return nil, summary, fmt.Errorf("读取 CSV 第 %d 行: %w", line, readErr)
		}
		summary.RawRows++
		iata := strings.ToUpper(strings.TrimSpace(cell(record, indexes["iata_code"])))
		if !airportIATAPattern.MatchString(iata) {
			summary.SkippedIATA++
			continue
		}
		country := strings.ToUpper(strings.TrimSpace(cell(record, indexes["iso_country"])))
		airportType := strings.ToLower(strings.TrimSpace(cell(record, indexes["type"])))
		scheduled := strings.TrimSpace(cell(record, indexes["scheduled_service"])) == "yes"
		inChinaRegion := country == "CN" || country == "HK" || country == "MO" || country == "TW"
		commercial := airportType == "large_airport" ||
			(airportType == "medium_airport" && (scheduled || inChinaRegion)) ||
			(airportType == "small_airport" && scheduled && inChinaRegion)
		if !commercial {
			summary.SkippedNonCommercial++
			if airportType == "closed" {
				summary.Closed++
			}
			continue
		}
		name := strings.TrimSpace(cell(record, indexes["name"]))
		city := strings.TrimSpace(cell(record, indexes["municipality"]))
		if name == "" || len([]rune(name)) > 200 || !countryPattern.MatchString(country) || len([]rune(city)) > 100 {
			summary.FatalProblems = append(summary.FatalProblems, fmt.Sprintf("第 %d 行 %s 字段不符合长度或国家码约束", line, iata))
			continue
		}
		if _, exists := rowsByIATA[iata]; exists {
			summary.FatalProblems = append(summary.FatalProblems, fmt.Sprintf("第 %d 行 IATA %s 重复", line, iata))
			continue
		}
		icaoText := strings.ToUpper(strings.TrimSpace(cell(record, indexes["gps_code"])))
		var icao *string
		if icaoText != "" {
			if !airportICAOPattern.MatchString(icaoText) {
				summary.InvalidICAO++
			} else if owner, exists := icaoOwners[icaoText]; exists {
				summary.FatalProblems = append(summary.FatalProblems, fmt.Sprintf("第 %d 行 ICAO %s 与 IATA %s 重复", line, icaoText, owner))
				continue
			} else {
				icaoOwners[icaoText] = iata
				icao = &icaoText
			}
		}
		var cityPointer *string
		if city != "" {
			cityPointer = &city
		}
		rowsByIATA[iata] = data.AirportSyncRecord{IATACode: iata, ICAOCode: icao, NameEN: name, CityNameEN: cityPointer, CountryCode: country, Enabled: true}
	}
	if len(rowsByIATA) == 0 {
		return nil, summary, errors.New("未解析到有效机场记录")
	}
	rows := make([]data.AirportSyncRecord, 0, len(rowsByIATA))
	for _, row := range rowsByIATA {
		rows = append(rows, row)
	}
	sort.Slice(rows, func(i, j int) bool { return rows[i].IATACode < rows[j].IATACode })
	summary.ValidRows = len(rows)
	return rows, summary, nil
}

func requiredIndexes(header []string, names ...string) (map[string]int, error) {
	indexes := make(map[string]int, len(header))
	for index, name := range header {
		indexes[strings.TrimPrefix(strings.TrimSpace(name), "\ufeff")] = index
	}
	for _, name := range names {
		if _, exists := indexes[name]; !exists {
			return nil, fmt.Errorf("CSV 缺少必需列 %q", name)
		}
	}
	return indexes, nil
}

func cell(record []string, index int) string {
	if index < 0 || index >= len(record) {
		return ""
	}
	return record[index]
}
