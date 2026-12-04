package seed

import (
	"slices"
	"strings"
	"testing"
)

func TestParseAirportsKeepsCommercialScope(t *testing.T) {
	t.Parallel()
	raw := []byte(strings.Join([]string{
		"iata_code,gps_code,name,municipality,iso_country,type,scheduled_service",
		"PVG,ZSPD,Shanghai Pudong International Airport,Shanghai,CN,large_airport,yes",
		"LGE,,Large Airport,City,US,large_airport,no",
		"MED,,Scheduled Medium Airport,City,US,medium_airport,yes",
		"CMN,,Mainland Medium Airport,City,CN,medium_airport,no",
		"HKN,,Hong Kong Medium Airport,City,HK,medium_airport,no",
		"MOS,,Macao Scheduled Small Airport,City,MO,small_airport,yes",
		"TWS,,Taiwan Scheduled Small Airport,City,TW,small_airport,yes",
		"OLD,,Closed Airport,City,CN,closed,yes",
		"SMA,ZSPD,Foreign Small Airport,City,US,small_airport,yes",
		"SMN,,Unscheduled Mainland Small Airport,City,CN,small_airport,no",
		"MDN,,Unscheduled Foreign Medium Airport,City,US,medium_airport,no",
		"HEL,,Heliport,City,HK,heliport,yes",
		"SEA,,Seaplane Base,City,TW,seaplane_base,yes",
		",ZZZZ,No IATA,Nowhere,US,large_airport,yes",
	}, "\n"))
	rows, summary, err := parseAirports(raw)
	if err != nil {
		t.Fatalf("parseAirports() error = %v", err)
	}
	if summary.ValidRows != 7 || summary.SkippedNonCommercial != 6 || summary.SkippedIATA != 1 || summary.Closed != 1 || len(summary.FatalProblems) != 0 {
		t.Fatalf("unexpected summary: rows=%d summary=%+v", len(rows), summary)
	}
	codes := make([]string, 0, len(rows))
	for _, row := range rows {
		if !row.Enabled {
			t.Errorf("保留的机场 %s 必须启用", row.IATACode)
		}
		codes = append(codes, row.IATACode)
	}
	if want := []string{"CMN", "HKN", "LGE", "MED", "MOS", "PVG", "TWS"}; !slices.Equal(codes, want) {
		t.Fatalf("商业机场代码 = %v，期望 %v", codes, want)
	}
}

func TestParseAirportsRejectsDuplicateCodes(t *testing.T) {
	t.Parallel()
	raw := []byte(strings.Join([]string{
		"iata_code,gps_code,name,municipality,iso_country,type,scheduled_service",
		"PVG,ZSPD,Shanghai Pudong International Airport,Shanghai,CN,large_airport,yes",
		"PVG,ZSSS,Duplicate IATA,Shanghai,CN,large_airport,yes",
		"SHA,ZSPD,Duplicate ICAO,Shanghai,CN,large_airport,yes",
	}, "\n"))
	_, summary, err := parseAirports(raw)
	if err != nil {
		t.Fatalf("parseAirports() error = %v", err)
	}
	if len(summary.FatalProblems) != 2 {
		t.Fatalf("fatal problems = %v, want 2", summary.FatalProblems)
	}
}

func TestParseAirportsRequiresHeaders(t *testing.T) {
	t.Parallel()
	_, _, err := parseAirports([]byte("iata_code,gps_code,name,municipality,iso_country,type\n"))
	if err == nil || !strings.Contains(err.Error(), `"scheduled_service"`) {
		t.Fatalf("缺少 scheduled_service 列时应失败，实际 %v", err)
	}
}
