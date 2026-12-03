package seed

import (
	"bytes"
	"context"
	"encoding/csv"
	"fmt"
	"io"
	"net/http"
	"os"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/roncin/roncin-go-admin/server/internal/data"
)

const (
	openFlightsSource = "OPENFLIGHTS"
	httpTimeout       = 30 * time.Second
)

var (
	airlineIATAPattern = regexp.MustCompile(`^[A-Z0-9]{2}$`)
	airlineICAOPattern = regexp.MustCompile(`^[A-Z0-9]{3}$`)
)

type airlineParseSummary struct {
	RawRows         int
	ValidAirlines   int
	EnrichedChinese int
	EnrichedAWB     int
	CargoOnly       int
	SkippedInactive int
	SkippedInvalid  int
	SourceHash      string
	RawHash         string
	ChineseHash     string
	ExistingNames   int
	TranslatedNames int
}

func loadAirlineSource(ctx context.Context, source string) ([]byte, string, error) {
	if strings.TrimSpace(source) == "" {
		return nil, "", fmt.Errorf("未找到仓库归档 airlines.dat，不自动下载替代源")
	}
	if !strings.HasPrefix(source, "http://") && !strings.HasPrefix(source, "https://") {
		raw, err := os.ReadFile(source)
		return raw, source, err
	}
	url := source
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, "", err
	}
	req.Header.Set("User-Agent", "roncin-go-admin-airline-sync/1.0")
	client := &http.Client{Timeout: httpTimeout}
	resp, err := client.Do(req)
	if err != nil {
		return nil, "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, "", fmt.Errorf("下载 OpenFlights 返回 HTTP %d", resp.StatusCode)
	}
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, "", err
	}
	return raw, url, nil
}

type candidateAirline struct {
	data.AirlineSyncRecord
	preferredScore int
}

func parseAirlines(raw []byte, sourceHash string) ([]data.AirlineSyncRecord, airlineParseSummary, error) {
	summary := airlineParseSummary{SourceHash: sourceHash}
	reader := csv.NewReader(bytes.NewReader(raw))
	reader.LazyQuotes = true
	reader.FieldsPerRecord = -1

	byIATA := make(map[string]candidateAirline)

	// 先注入已知重点航司（确保货运航司如 Cargolux, FedEx, UPS 等不受 OpenFlights Active=N 过滤影响）
	for iata, meta := range knownAirlines {
		nameZH := meta.NameZH
		awbPrefix := meta.AWBPrefix
		nameEN := meta.NameEN
		countryCode := meta.CountryCode
		var icaoPtr *string
		if meta.ICAOCode != "" {
			icao := meta.ICAOCode
			icaoPtr = &icao
		}
		byIATA[iata] = candidateAirline{
			AirlineSyncRecord: data.AirlineSyncRecord{
				IATACode:    iata,
				ICAOCode:    icaoPtr,
				AWBPrefix:   &awbPrefix,
				NameZH:      &nameZH,
				NameEN:      nameEN,
				CountryCode: countryCode,
				CargoOnly:   meta.CargoOnly,
				Enabled:     true,
			},
			preferredScore: 1000,
		}
	}

	for {
		record, err := reader.Read()
		if err == io.EOF {
			break
		}
		if err != nil {
			summary.SkippedInvalid++
			continue
		}
		summary.RawRows++
		if len(record) < 8 {
			summary.SkippedInvalid++
			continue
		}

		// 字段：0:ID, 1:Name, 2:Alias, 3:IATA, 4:ICAO, 5:Callsign, 6:Country, 7:Active
		name := strings.TrimSpace(record[1])
		iata := strings.ToUpper(strings.TrimSpace(record[3]))
		icao := strings.ToUpper(strings.TrimSpace(record[4]))
		country := strings.TrimSpace(record[6])
		active := strings.ToUpper(strings.TrimSpace(record[7]))

		if active != "Y" {
			summary.SkippedInactive++
			continue
		}

		if !airlineIATAPattern.MatchString(iata) || iata == "--" {
			summary.SkippedInvalid++
			continue
		}

		countryCode := mapOpenFlightsCountry(country)
		if countryCode == "" {
			summary.SkippedInvalid++
			continue
		}

		var icaoPtr *string
		if airlineICAOPattern.MatchString(icao) {
			icaoPtr = &icao
		}

		meta, isKnown := enrichAirlineInfo(iata)
		score := 0
		var nameZH *string
		var awbPrefix *string
		cargoOnly := false

		if isKnown {
			score = 500
			nameZH = &meta.NameZH
			awbPrefix = &meta.AWBPrefix
			cargoOnly = meta.CargoOnly
			if meta.NameEN != "" {
				name = meta.NameEN
			}
			if meta.CountryCode != "" {
				countryCode = meta.CountryCode
			}
			if meta.ICAOCode != "" {
				icaoVal := meta.ICAOCode
				icaoPtr = &icaoVal
			}
		}

		if icaoPtr != nil {
			score += 10
		}
		if !strings.Contains(strings.ToLower(name), "domestic") {
			score += 5
		}

		candidate := candidateAirline{
			AirlineSyncRecord: data.AirlineSyncRecord{
				IATACode:    iata,
				ICAOCode:    icaoPtr,
				AWBPrefix:   awbPrefix,
				NameZH:      nameZH,
				NameEN:      name,
				CountryCode: countryCode,
				CargoOnly:   cargoOnly,
				Enabled:     true,
			},
			preferredScore: score,
		}

		if existing, exists := byIATA[iata]; !exists || candidate.preferredScore > existing.preferredScore {
			byIATA[iata] = candidate
		}
	}

	// 解决 ICAO 重复冲突
	icaoOwner := make(map[string]string)
	// 先让评分高的航司认领 ICAO
	sortedIATAs := make([]string, 0, len(byIATA))
	for iata := range byIATA {
		sortedIATAs = append(sortedIATAs, iata)
	}
	sort.Slice(sortedIATAs, func(i, j int) bool {
		if byIATA[sortedIATAs[i]].preferredScore == byIATA[sortedIATAs[j]].preferredScore {
			return sortedIATAs[i] < sortedIATAs[j]
		}
		return byIATA[sortedIATAs[i]].preferredScore > byIATA[sortedIATAs[j]].preferredScore
	})

	for _, iata := range sortedIATAs {
		cand := byIATA[iata]
		if cand.ICAOCode != nil {
			icao := *cand.ICAOCode
			if owner, exists := icaoOwner[icao]; exists && owner != iata {
				// 该 ICAO 已被其它更优的航司认领，清除本航司的 ICAO 以免触发唯一索引冲突
				cand.ICAOCode = nil
				byIATA[iata] = cand
			} else {
				icaoOwner[icao] = iata
			}
		}
	}

	result := make([]data.AirlineSyncRecord, 0, len(byIATA))
	for _, iata := range sortedIATAs {
		rec := byIATA[iata].AirlineSyncRecord
		result = append(result, rec)
		summary.ValidAirlines++
		if rec.NameZH != nil {
			summary.EnrichedChinese++
		}
		if rec.AWBPrefix != nil {
			summary.EnrichedAWB++
		}
		if rec.CargoOnly {
			summary.CargoOnly++
		}
	}

	sort.Slice(result, func(i, j int) bool { return result[i].IATACode < result[j].IATACode })
	return result, summary, nil
}
