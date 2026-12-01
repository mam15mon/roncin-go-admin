package main

import (
	"encoding/json"
	"testing"
)

func TestFlexibleIntAcceptsNumberAndString(t *testing.T) {
	for _, input := range []string{`2`, `"2"`} {
		var value flexibleInt
		if err := json.Unmarshal([]byte(input), &value); err != nil {
			t.Fatalf("Unmarshal(%s) error = %v", input, err)
		}
		if value != 2 {
			t.Fatalf("Unmarshal(%s) = %d, want 2", input, value)
		}
	}
}

func TestAddRegionKeepsOnlyValidAdministrativeCodes(t *testing.T) {
	rows := make(map[string]regionRow)
	addRegion(rows, regionNode{Code: "310000000000", Name: " 上海市 ", Level: 1}, nil, defaultTable)
	addRegion(rows, regionNode{Code: "资料暂缺", Name: "台湾省", Level: 1}, nil, defaultTable)
	if len(rows) != 1 || rows["310000000000"].Name != "上海市" {
		t.Fatalf("rows = %#v", rows)
	}
}

func TestAddRegionRejectsInvalidLevel(t *testing.T) {
	rows := make(map[string]regionRow)
	addRegion(rows, regionNode{Code: "310000000000", Name: "上海市", Level: 4}, nil, defaultTable)
	if len(rows) != 0 {
		t.Fatalf("rows = %#v, want empty", rows)
	}
}

func TestCollectProvinceRegions(t *testing.T) {
	type expectedRegion struct {
		code       string
		level      int
		parentCode string
	}
	tests := []struct {
		name         string
		provinceCode string
		children     []regionNode
		want         []expectedRegion
	}{
		{
			name:         "天津市直挂区县",
			provinceCode: "120000000000",
			children: []regionNode{
				{Code: "120101000000", Name: "和平区", Level: 3},
			},
			want: []expectedRegion{
				{code: "120101000000", level: 3, parentCode: "120000000000"},
			},
		},
		{
			name:         "普通省的省市区县层级",
			provinceCode: "320000000000",
			children: []regionNode{
				{Code: "320100000000", Name: "南京市", Level: 2, Children: []regionNode{
					{Code: "320102000000", Name: "玄武区", Level: 3},
				}},
			},
			want: []expectedRegion{
				{code: "320100000000", level: 2, parentCode: "320000000000"},
				{code: "320102000000", level: 3, parentCode: "320100000000"},
			},
		},
		{
			name:         "海南省同时包含地级市和省直辖县",
			provinceCode: "460000000000",
			children: []regionNode{
				{Code: "460100000000", Name: "海口市", Level: 2, Children: []regionNode{
					{Code: "460105000000", Name: "秀英区", Level: 3},
				}},
				{Code: "469021000000", Name: "定安县", Level: 3},
			},
			want: []expectedRegion{
				{code: "460100000000", level: 2, parentCode: "460000000000"},
				{code: "460105000000", level: 3, parentCode: "460100000000"},
				{code: "469021000000", level: 3, parentCode: "460000000000"},
			},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			rows := collectProvinceRegions(tt.provinceCode, tt.children, defaultTable)
			if len(rows) != len(tt.want) {
				t.Errorf("记录数 = %d，期望 %d", len(rows), len(tt.want))
			}
			for _, want := range tt.want {
				row, ok := rows[want.code]
				if !ok {
					t.Errorf("缺少区划 %s", want.code)
					continue
				}
				if row.Level != want.level {
					t.Errorf("区划 %s 的层级 = %d，期望 %d", want.code, row.Level, want.level)
				}
				if row.ParentCode == nil {
					t.Errorf("区划 %s 没有父级编码，期望 %s", want.code, want.parentCode)
				} else if *row.ParentCode != want.parentCode {
					t.Errorf("区划 %s 的父级编码 = %s，期望 %s", want.code, *row.ParentCode, want.parentCode)
				}
			}
		})
	}
}
