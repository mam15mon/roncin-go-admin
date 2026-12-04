package seed

import (
	"archive/zip"
	"bytes"
	"encoding/csv"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/roncin/roncin-go-admin/server/internal/data"
)

func portChineseFixture(t *testing.T, records [][]string) []byte {
	t.Helper()
	var buffer bytes.Buffer
	writer := csv.NewWriter(&buffer)
	if err := writer.WriteAll(append([][]string{portChineseColumns}, records...)); err != nil {
		t.Fatal(err)
	}
	return buffer.Bytes()
}

func TestAttachPortChineseNamesValidatesWhitelistIdentity(t *testing.T) {
	t.Parallel()
	ports := []data.PortSyncRecord{{UNLocode: "CNSHG", NameEN: "Shanghai", CountryCode: "CN", TransportModes: []string{"SEA"}, Enabled: true}}
	valid := []string{"CNSHG", "Shanghai", "上海", "existing", "编制来源"}
	cases := []struct {
		name string
		edit func([]string) [][]string
		want string
	}{
		{"空白名单", func(row []string) [][]string { return nil }, "没有港口记录"},
		{"底表无此代码", func(row []string) [][]string {
			extra := append([]string(nil), row...)
			extra[0] = "USLAX"
			return [][]string{row, extra}
		}, "不属于当前海港集合"},
		{"重复", func(row []string) [][]string { return [][]string{row, row} }, "重复"},
		{"英文错配", func(row []string) [][]string { row[1] = "Shanghai Terminal"; return [][]string{row} }, "英文身份不一致"},
		{"英文大小写不符", func(row []string) [][]string { row[1] = "shanghai"; return [][]string{row} }, "英文身份不一致"},
		{"国家错配", func(row []string) [][]string { row[0] = "USSHG"; return [][]string{row} }, "不属于当前海港集合"},
		{"空中文", func(row []string) [][]string { row[2] = ""; return [][]string{row} }, "中文名无效"},
		{"原文占位", func(row []string) [][]string { row[2] = "Shanghai"; return [][]string{row} }, "中文名无效"},
		{"原文加港占位", func(row []string) [][]string { row[2] = "Shanghai港"; return [][]string{row} }, "中文名无效"},
		{"原文加港口占位", func(row []string) [][]string { row[2] = "港口Shanghai"; return [][]string{row} }, "中文名无效"},
		{"单字港占位", func(row []string) [][]string { row[2] = "港"; return [][]string{row} }, "中文名无效"},
		{"国家代码占位", func(row []string) [][]string { row[2] = "中国CNSHG"; return [][]string{row} }, "中文名无效"},
		{"未知占位", func(row []string) [][]string { row[2] = "未知港口"; return [][]string{row} }, "中文名无效"},
		{"中文超长", func(row []string) [][]string { row[2] = strings.Repeat("港", 201); return [][]string{row} }, "中文名无效"},
		{"中文空白", func(row []string) [][]string { row[2] = " 上海 "; return [][]string{row} }, "中文名无效"},
		{"非法类别", func(row []string) [][]string { row[3] = "official"; return [][]string{row} }, "名称类别"},
		{"空类别", func(row []string) [][]string { row[3] = ""; return [][]string{row} }, "名称类别"},
		{"空来源", func(row []string) [][]string { row[4] = " "; return [][]string{row} }, "来源说明为空"},
		{"代码格式", func(row []string) [][]string { row[0] = "cnshg"; return [][]string{row} }, "不符合 UN/LOCODE 格式"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			summary := unlocodeParseSummary{}
			rows, err := attachPortChineseNames(ports, portChineseFixture(t, tc.edit(append([]string(nil), valid...))), []byte("zip"), &summary)
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("应拒绝 %s 并提示 %q，实际 %v", tc.name, tc.want, err)
			}
			if rows != nil || ports[0].NameZH != "" || summary.ValidPorts != 0 {
				t.Fatal("失败校验不得返回部分结果或修改调用方数据")
			}
		})
	}
	for _, raw := range [][]byte{[]byte("invalid,header\n"), []byte{0xff}, []byte("un_locode,name_en,name_zh,name_kind,source_ref\nCNSHG,Shanghai,上海\n")} {
		if _, err := attachPortChineseNames(ports, raw, nil, &unlocodeParseSummary{}); err == nil {
			t.Fatal("应拒绝错误表头、编码或列数")
		}
	}
}

func TestAttachPortChineseNamesFiltersAndTracksBothSources(t *testing.T) {
	t.Parallel()
	ports := []data.PortSyncRecord{
		{UNLocode: "CNSHG", NameEN: "Shanghai", CountryCode: "CN", TransportModes: []string{"SEA", "RAIL"}, Enabled: true},
		{UNLocode: "USLAX", NameEN: "Los Angeles", CountryCode: "US"},
		{UNLocode: "USXYZ", NameEN: "Unlisted Port", CountryCode: "US"},
	}
	records := [][]string{{"USLAX", "Los Angeles", "洛杉矶", "translated", "按英文音译"}, {"CNSHG", "Shanghai", "上海", "existing", "中文原名"}}
	raw := portChineseFixture(t, records)
	summary := unlocodeParseSummary{ValidPorts: len(ports)}
	rows, err := attachPortChineseNames(ports, raw, []byte("zip"), &summary)
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 2 || rows[0].UNLocode != "CNSHG" || rows[1].UNLocode != "USLAX" || rows[0].NameZH != "上海" || rows[1].NameZH != "洛杉矶" || rows[0].CountryCode != "CN" || !rows[0].Enabled || strings.Join(rows[0].TransportModes, ",") != "SEA,RAIL" || ports[0].NameZH != "" {
		t.Fatalf("白名单仅保留指定港口，按代码排序并保留底表身份: %+v", rows)
	}
	if summary.ValidPorts != 2 || summary.FilteredNonCommercial != 1 || summary.ChineseNames != 2 || summary.ExistingNames != 1 || summary.TranslatedNames != 1 {
		t.Fatalf("中文关联或摘要错误：rows=%+v summary=%+v", rows, summary)
	}
	for _, change := range []struct{ zip, csv []byte }{{[]byte("zip2"), raw}, {[]byte("zip"), append(append([]byte(nil), raw...), '\n')}} {
		changed := unlocodeParseSummary{}
		if _, err := attachPortChineseNames(ports, change.csv, change.zip, &changed); err != nil {
			t.Fatal(err)
		}
		if changed.SourceHash == summary.SourceHash || len(changed.SourceHash) != 64 {
			t.Fatal("任一源文件变化必须改变联合指纹")
		}
	}
}

func TestPortUNLocodeOfflinePreviewAndExplicitApply(t *testing.T) {
	t.Setenv("DATABASE_SOURCE", "")
	dir := t.TempDir()
	var buffer bytes.Buffer
	writer := zip.NewWriter(&buffer)
	for _, name := range partNames {
		entry, err := writer.Create("2025-1 " + name)
		if err != nil {
			t.Fatal(err)
		}
		if name == partNames[0] {
			if _, err := entry.Write([]byte(",CN,SHG,Shanghai,Shanghai,SH,1-------,AI,9501,,,\n,CN,TAO,Qingdao Jiaodong International Apt,Qingdao Jiaodong International Apt,SD,---4----,AS,2501,,,\n")); err != nil {
				t.Fatal(err)
			}
		}
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	source := filepath.Join(dir, "ports.zip")
	chineseSource := filepath.Join(dir, "custom.csv")
	if err := os.WriteFile(source, buffer.Bytes(), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(chineseSource, portChineseFixture(t, [][]string{{"CNSHG", "Shanghai", "上海", "existing", "中文原名"}}), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := runTestCLI("sync", "-only", "unlocode", "-source", source, "-chinese-source", chineseSource); err != nil {
		t.Fatalf("无数据库配置也应完成离线预览：%v", err)
	}
	if _, err := runTestCLI("sync", "-only", "unlocode", "-source", source, "-chinese-source", chineseSource, "-apply"); err == nil || !strings.Contains(err.Error(), "DATABASE_SOURCE") {
		t.Fatalf("显式写入必须要求数据库配置：%v", err)
	}
	// 校验必须先于数据库初始化，错误配置不能掩盖源文件错配。
	t.Setenv("DATABASE_SOURCE", "invalid")
	if err := os.WriteFile(chineseSource, portChineseFixture(t, [][]string{{"CNTAO", "Qingdao Jiaodong International Apt", "青岛胶东国际机场", "existing", "中文原名"}}), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := runTestCLI("sync", "-only", "unlocode", "-source", source, "-chinese-source", chineseSource, "-apply"); err == nil || !strings.Contains(err.Error(), "CNTAO 不属于当前海港集合") {
		t.Fatalf("必须先校验源文件：%v", err)
	}
}

func TestBundledChinesePortsCoverCommercialWhitelist(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "seeds", "loc251csv.zip"))
	if err != nil {
		t.Fatal(err)
	}
	files, release, err := readCodeListFiles(raw)
	if err != nil {
		t.Fatal(err)
	}
	ports, summary, err := parseUNLocode(files, raw)
	if err != nil {
		t.Fatal(err)
	}
	if release != "2025-1" || len(ports) != 17524 || summary.ValidPorts != len(ports) || len(summary.FatalProblems) != 0 {
		t.Fatalf("应从 2025-1 完整解析 17,524 个海港身份：release=%s summary=%+v", release, summary)
	}
	chinese, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "seeds", "ports.zh-CN.csv"))
	if err != nil {
		t.Fatal(err)
	}
	rows, err := attachPortChineseNames(ports, chinese, raw, &summary)
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 4246 || summary.ValidPorts != len(rows) || summary.ChineseNames != len(rows) || summary.FilteredNonCommercial != 13278 || len(summary.FatalProblems) != 0 {
		t.Fatalf("商业港口白名单必须覆盖 4,246 个港口：%+v", summary)
	}
	// 宁波、深圳、青岛的示例空港码在本版无海港功能，这里验证其官方海港码。
	corePorts := strings.Fields(`CNSHG CNNBO CNNBG CNSNZ CNSZP CNYTN CNSHK CNQDG CNQIN CNTXG CNGZG CNNSA HKHKG
		SGSIN MYPKG MYTPP THLCH VNCLI VNCMT AEJEA AEDXB SADMM NLRTM BEANR DEHAM GBFXT USLAX USLGB USNYC USSAV USHOU BRSSZ AUSYD EGEDK`)
	retained := make(map[string]bool, len(rows))
	for _, row := range rows {
		if row.NameZH == "" {
			t.Errorf("港口 %s 缺少中文名", row.UNLocode)
		}
		retained[row.UNLocode] = true
	}
	for _, code := range corePorts {
		if !retained[code] {
			t.Errorf("商业白名单缺少港口 %s", code)
		}
	}
	for _, code := range []string{"CNNGB", "CNSZX", "CNTAO"} {
		if retained[code] {
			t.Errorf("空港 %s 不得进入海港白名单", code)
		}
	}
}
