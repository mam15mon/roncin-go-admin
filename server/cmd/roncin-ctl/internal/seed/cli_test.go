package seed

import (
	"bytes"
	"context"
	"io"
	"path/filepath"
	"strings"
	"testing"
	"time"

	seeddata "github.com/roncin/roncin-go-admin/server/cmd/roncin-ctl/internal/seeddata"
	"github.com/roncin/roncin-go-admin/server/internal/data"
)

func runTestCLI(args ...string) (string, error) {
	var out bytes.Buffer
	err := Run(context.Background(), args, &out, io.Discard)
	return out.String(), err
}

func bundledSeedsDir(t *testing.T) string {
	t.Helper()
	path, err := filepath.Abs(filepath.Join("..", "..", "..", "..", "seeds"))
	if err != nil {
		t.Fatal(err)
	}
	return path
}

func TestSyncOptionsRejectAmbiguousOverrides(t *testing.T) {
	for _, args := range [][]string{
		{"-source", "/tmp/seed"},
		{"-chinese-source=", "-only", "airports,ports"},
		{"-release=x", "-only", "regions,airports"},
	} {
		if _, err := runTestCLI(append([]string{"sync"}, args...)...); err == nil || !strings.Contains(err.Error(), "单个数据集") {
			t.Fatalf("参数 %v 应仅接受单个数据集，实际 %v", args, err)
		}
	}
	for _, tc := range []struct {
		args []string
		want string
	}{
		{[]string{"-only", "unlocode,ports"}, "重复指定数据集"},
		{[]string{"-only", "not-a-dataset"}, "未知数据集"},
		{[]string{"-only", "ports", "-fetch-regions"}, "要求选中 regions"},
		{[]string{"-only", "regions", "-write-regions-snapshot"}, "必须配合 -fetch-regions"},
		{[]string{"-only", "regions", "-chinese-source=x"}, "不支持 -chinese-source"},
	} {
		if _, err := runTestCLI(append([]string{"sync"}, tc.args...)...); err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Fatalf("参数 %v 应返回 %q，实际 %v", tc.args, tc.want, err)
		}
	}
	got, err := selectDatasets("regions, unlocode,shipping-agents")
	if err != nil || len(got) != 3 || got[0].key != data.DatasetShippingAgents || got[1].key != data.DatasetPorts || got[2].key != data.DatasetRegions {
		t.Fatalf("应按同步顺序解析数据集与别名，实际 %+v，%v", got, err)
	}
}

func TestDatasetStateMatchesHashCacheAndRecordedCount(t *testing.T) {
	now := time.Now()
	local := prepared{source: "official", version: "v2", hash: "sha"}
	for _, tc := range []struct {
		name                  string
		key, version, hash    string
		sourceCount, recorded int
		syncedAt              *time.Time
		want                  string
		force                 bool
	}{
		{"还没有同步记录", data.DatasetPorts, "", "", 0, 0, nil, "未同步", false},
		{"保留停用行且同源数吻合", data.DatasetPorts, "v2", "sha", 101, 101, &now, "最新", false},
		{"本地快照已更新", data.DatasetPorts, "v2", "old-sha", 100, 100, &now, "待更新", false},
		{"同源停用行丢失", data.DatasetPorts, "v2", "sha", 100, 101, &now, "计数漂移", false},
		{"多出同源记录", data.DatasetPorts, "v2", "sha", 101, 100, &now, "计数漂移", false},
		{"船代允许保留额外同源记录", data.DatasetShippingAgents, "v2", "sha", 30, 29, &now, "最新", false},
		{"船代实际少于记录", data.DatasetShippingAgents, "v2", "sha", 28, 29, &now, "计数漂移", false},
		{"只改版本必须强制同步", data.DatasetPorts, "v1", "sha", 100, 100, &now, "待更新", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			status := seeddata.DatasetStatus{
				IndustryReferenceDatasetStatus: data.IndustryReferenceDatasetStatus{
					DatasetKey: tc.key, SourceCount: tc.sourceCount, LastSource: local.source, LastVersion: tc.version,
					LastHash: tc.hash, LastSyncedAt: tc.syncedAt,
				},
				RecordedCount: tc.recorded,
			}
			if label, force := datasetState(local, status); label != tc.want || force != tc.force {
				t.Fatalf("状态 = %s，强刷 = %v；期望 %s，%v", label, force, tc.want, tc.force)
			}
		})
	}
}
