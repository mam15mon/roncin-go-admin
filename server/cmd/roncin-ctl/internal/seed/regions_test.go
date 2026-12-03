package seed

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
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

func TestRegionSnapshotValidatesArchiveAndSchema(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join(bundledSeedsDir(t), regionSnapshotFile))
	if err != nil {
		t.Fatal(err)
	}
	rows, version, err := parseRegionSnapshot(raw)
	if err != nil || version != defaultTable || len(rows) != 3213 || rows[0].Code != "110000000000" || rows[0].ParentCode != nil {
		t.Fatalf("快照数据不符：版本 %q，条数 %d，错误 %v", version, len(rows), err)
	}

	for _, tc := range []struct{ old, replacement, want string }{
		{`"MCA_DMFW"`, `"OTHER"`, "source 必须"},
		{`"china_geo_names"`, `" "`, "sourceVersion"},
		{`"count": 3213`, `"count": 3212`, "count"},
		{`"code": "110000000000"`, `"code": "11000000000"`, "12 位数字"},
		{`"code": "110101000000"`, `"code": "110000000000"`, "重复"},
		{`"level": 1`, `"level": 4`, "level"},
		{`"code": "110000000000"`, `"code": "116000000000"`, "升序"},
	} {
		invalid := strings.Replace(string(raw), tc.old, tc.replacement, 1)
		if _, _, err := parseRegionSnapshot([]byte(invalid)); err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Errorf("应拒绝 %s 并提示 %s，实际 %v", tc.replacement, tc.want, err)
		}
	}
}

type regionTransportFunc func(*http.Request) (*http.Response, error)

func (f regionTransportFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestFetchRegionsWritesCanonicalSnapshotWithoutDatabase(t *testing.T) {
	t.Setenv("DATABASE_SOURCE", "invalid")
	transport := http.DefaultTransport
	t.Cleanup(func() { http.DefaultTransport = transport })
	http.DefaultTransport = regionTransportFunc(func(r *http.Request) (*http.Response, error) {
		code := r.URL.Query().Get("code")
		var value string
		switch code {
		case "":
			value = `{"data":{"children":[{"code":"320000000000","name":"江苏省","level":1},{"code":"110000000000","name":"北京市","level":1}]}}`
		case "320000000000":
			value = `{"data":{"children":[{"code":"320100000000","name":"南京市","level":2}]}}`
		case "110000000000":
			value = `{"data":{"children":[{"code":"110101000000","name":"东城区","level":3}]}}`
		default:
			return nil, fmt.Errorf("意外的行政区划请求 %s", r.URL)
		}
		return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(value))}, nil
	})
	dir := t.TempDir()
	out, err := runTestCLI("sync", "-only", "regions", "-seeds-dir", dir,
		"-fetch-regions", "-write-regions-snapshot", "-release", "test-release")
	if err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(filepath.Join(dir, regionSnapshotFile))
	if err != nil {
		t.Fatal(err)
	}
	rows, version, err := parseRegionSnapshot(raw)
	if err != nil || len(rows) != 4 || version != "test-release" || rows[0].Code != "110000000000" {
		t.Fatalf("规范快照解析异常：%+v，%q，%v", rows, version, err)
	}
	offline, err := runTestCLI("sync", "-only", "regions", "-seeds-dir", dir)
	digest := sourceFingerprint(raw)
	if err != nil || !strings.Contains(out, digest) || !strings.Contains(offline, digest) {
		t.Fatalf("抓取快照与离线导入必须使用相同 SHA-256：%s\n%s\n%v", out, offline, err)
	}

	t.Chdir(t.TempDir())
	t.Setenv("INIT_CWD", "")
	args := []string{"sync", "-only", "regions", "-fetch-regions", "-write-regions-snapshot"}
	if _, err := runTestCLI(args...); err == nil || !strings.Contains(err.Error(), "请指定 -seeds-dir") {
		t.Fatalf("没有可写的种子目录时应提示显式传参：%v", err)
	}
	detected := filepath.Join("server", "seeds")
	if err := os.MkdirAll(detected, 0o700); err != nil {
		t.Fatal(err)
	}
	if _, err := runTestCLI(args...); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(detected, regionSnapshotFile)); err != nil {
		t.Fatalf("应将快照写入自动探测到的目录：%v", err)
	}
}
