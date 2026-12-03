package data

import (
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/port"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/shippinglinecontainerprefix"
	"github.com/roncin/roncin-go-admin/server/internal/platform/searchtext"
)

func TestIndustryReferenceSyncPostgres(t *testing.T) {
	d, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	ctx := t.Context()
	store := NewIndustryReferenceSyncStore(d)
	client := d.db
	statuses, err := store.GetIndustryReferenceStatus(ctx)
	if err != nil || len(statuses) != 6 {
		t.Fatalf("空表应返回六个目录的空状态: %+v，%v", statuses, err)
	}
	for _, status := range statuses {
		if status != (IndustryReferenceDatasetStatus{DatasetKey: status.DatasetKey}) {
			t.Fatalf("未同步目录的初始状态不正确: %+v", status)
		}
	}

	const source, version, hash = "official-test", "v1", "sha-v1"
	oldPort := client.Port.Create().SetUnLocode("CNNTG").SetNameEn("Dev Port").SetCountryCode("CN").
		SetTransportModes([]string{"SEA"}).SetSource("dev-seed").SaveX(ctx)
	client.Port.Create().SetUnLocode("CNMAN").SetNameEn("Manual Port").SetCountryCode("CN").
		SetTransportModes([]string{"SEA"}).SetSource("manual").SaveX(ctx)
	oldAirport := client.Airport.Create().SetIataCode("NTG").SetNameEn("Dev Airport").SetCityNameZh("南通市").
		SetCountryCode("CN").SetSource("dev-seed").SaveX(ctx)
	client.Airport.Create().SetIataCode("MNL").SetNameEn("Manual Airport").SetCountryCode("PH").SetSource("manual").SaveX(ctx)
	oldAirline := client.Airline.Create().SetIataCode("MU").SetIcaoCode("CES").SetNameEn("Dev Airline").
		SetCountryCode("CN").SetSource("dev-seed").SaveX(ctx)
	client.Airline.Create().SetIataCode("ZZ").SetIcaoCode("ZZZ").SetNameEn("Manual Airline").SetCountryCode("CN").SetSource("manual").SaveX(ctx)
	oldLine := client.ShippingLine.Create().SetScacCode("COS").SetNameZh("开发船司").SetNameEn("Dev Line").
		SetCountryCode("CN").SetSource("dev-seed").SaveX(ctx)
	client.ShippingLine.Create().SetScacCode("MAN").SetNameZh("手工船司").SetNameEn("Manual Line").SetCountryCode("CN").SetSource("manual").SaveX(ctx)
	client.MasterDataItem.Create().SetKind("shipping_agent").SetCode("MANUAL-AGENT").SetName("手工船代").SetEnabled(false).SaveX(ctx)
	client.MasterDataItem.Create().SetKind("cargo_category").SetCode("UNRELATED").SetName("其他字典").SetSource(ShippingAgentSnapshotSource).SaveX(ctx)

	ports := []PortSyncRecord{
		{UNLocode: oldPort.UnLocode, NameZH: "南通港", NameEN: "Nantong Port", CountryCode: "CN", TransportModes: []string{"SEA", "RAIL"}, Enabled: true},
		{UNLocode: "CNLYG", NameZH: "连云港", NameEN: "Lianyungang Port", CountryCode: "CN", TransportModes: []string{"SEA"}, Enabled: true},
	}
	airports := []AirportSyncRecord{
		{IATACode: oldAirport.IataCode, NameZH: "兴东机场", NameEN: "Xingdong Airport", CountryCode: "CN", Enabled: true},
		{IATACode: "NKG", NameZH: "禄口机场", NameEN: "Lukou Airport", CountryCode: "CN", Enabled: true},
	}
	airlines := []AirlineSyncRecord{
		{IATACode: oldAirline.IataCode, ICAOCode: oldAirline.IcaoCode, NameZH: optionalString("东方航空"), NameEN: "China Eastern", CountryCode: "CN", Enabled: true},
		{IATACode: "CZ", NameZH: optionalString("南方航空"), NameEN: "China Southern", CountryCode: "CN", Enabled: true},
	}
	lines := []ShippingLineSyncRecord{
		{SCACCode: oldLine.ScacCode, NameZH: "中远海运", NameEN: "Cosco Shipping", CountryCode: "CN", ContainerPrefixes: []string{"COSU", "CSNU"}, Enabled: true},
		{SCACCode: "MSK", NameZH: "马士基航运", NameEN: "Maersk", CountryCode: "DK", ContainerPrefixes: []string{"MSKU"}, Enabled: true},
	}
	regions := []AdministrativeRegionSyncRecord{
		{Code: "320000000000", Name: "江苏省", Level: 1, RegionType: optionalString("省")},
		{Code: "320600000000", Name: "南通市", Level: 2, ParentCode: optionalString("320000000000")},
	}
	agents := []ShippingAgentSyncRecord{
		{SourceID: 1, Name: "星海船代", NameEN: "Starlight Agency", SortOrder: 4},
		{SourceID: 2, Name: "华洋船代", NameEN: "Huayang Agency", SortOrder: 8},
	}

	type applySync func(string, ...IndustryReferenceSyncOptions) (IndustryReferenceSyncResult, error)
	tests := []struct {
		dataset   referenceDataset
		apply     applySync
		want      IndustryReferenceSyncResult
		initial   IndustryReferenceDatasetStatus
		codeField string
		code      string
		oldID     uuid.UUID
		keywords  string
	}{
		{portDataset, func(hash string, opts ...IndustryReferenceSyncOptions) (IndustryReferenceSyncResult, error) {
			return store.ApplyPorts(ctx, source, version, hash, ports, opts...)
		}, IndustryReferenceSyncResult{Created: 1, Updated: 1}, IndustryReferenceDatasetStatus{TotalCount: 3, EnabledCount: 3},
			port.FieldUnLocode, ports[0].UNLocode, oldPort.ID, searchtext.Build("南通港", "Nantong Port")},
		{airportDataset, func(hash string, opts ...IndustryReferenceSyncOptions) (IndustryReferenceSyncResult, error) {
			return store.ApplyAirports(ctx, source, version, hash, airports, opts...)
		}, IndustryReferenceSyncResult{Created: 1, Updated: 1}, IndustryReferenceDatasetStatus{TotalCount: 3, EnabledCount: 3},
			"iata_code", airports[0].IATACode, oldAirport.ID, searchtext.Build("兴东机场", "Xingdong Airport", "南通市")},
		{airlineDataset, func(hash string, opts ...IndustryReferenceSyncOptions) (IndustryReferenceSyncResult, error) {
			return store.ApplyAirlines(ctx, source, version, hash, airlines, opts...)
		}, IndustryReferenceSyncResult{Created: 1, Updated: 1}, IndustryReferenceDatasetStatus{TotalCount: 3, EnabledCount: 3},
			"iata_code", airlines[0].IATACode, oldAirline.ID, searchtext.Build("东方航空", "China Eastern")},
		{shippingLineDataset, func(hash string, opts ...IndustryReferenceSyncOptions) (IndustryReferenceSyncResult, error) {
			return store.ApplyShippingLinesWithMeta(ctx, source, version, hash, lines, opts...)
		}, IndustryReferenceSyncResult{Created: 1, Updated: 1}, IndustryReferenceDatasetStatus{TotalCount: 3, EnabledCount: 3},
			"scac_code", lines[0].SCACCode, oldLine.ID, searchtext.Build("中远海运", "Cosco Shipping")},
		{regionDataset, func(hash string, opts ...IndustryReferenceSyncOptions) (IndustryReferenceSyncResult, error) {
			return store.ApplyAdministrativeRegionsWithMeta(ctx, source, version, hash, regions, opts...)
		}, IndustryReferenceSyncResult{Created: 2}, IndustryReferenceDatasetStatus{TotalCount: 2, EnabledCount: 2},
			"code", regions[0].Code, uuid.Nil, searchtext.Build("江苏省")},
		{shippingAgentDataset, func(hash string, opts ...IndustryReferenceSyncOptions) (IndustryReferenceSyncResult, error) {
			return store.ApplyShippingAgentsWithMeta(ctx, version, hash, agents, opts...)
		}, IndustryReferenceSyncResult{Created: 2}, IndustryReferenceDatasetStatus{TotalCount: 3, EnabledCount: 2},
			"code", agents[0].Code(), uuid.Nil, searchtext.Build("星海船代", "Starlight Agency")},
	}
	for _, tc := range tests {
		t.Run(tc.dataset.key, func(t *testing.T) {
			got, err := tc.apply(hash)
			assertReferenceSyncResult(t, got, err, tc.want)
			lastSource := source
			if tc.dataset.key == DatasetShippingAgents {
				lastSource = ShippingAgentSnapshotSource
			}
			var id uuid.UUID
			var rowSource, keywords string
			query := fmt.Sprintf("SELECT id, source, search_keywords FROM %s WHERE %s AND %s = $1", tc.dataset.table, tc.dataset.scope, tc.codeField)
			if err := d.sqlDB.QueryRowContext(ctx, query, tc.code).Scan(&id, &rowSource, &keywords); err != nil {
				t.Fatal(err)
			}
			if rowSource != lastSource || keywords != tc.keywords || id.Version() != 7 || (tc.oldID != uuid.Nil && id != tc.oldID) {
				t.Fatalf("主数据来源、UUID 或拼音检索键有误: %s, %s, %q", id, rowSource, keywords)
			}
			status := referenceSyncStatus(t, store, tc.dataset.key)
			if status.LastSyncedAt == nil || status.LastHash != hash || status.LastVersion != version || status.LastSource != lastSource ||
				status.TotalCount != tc.initial.TotalCount || status.EnabledCount != tc.initial.EnabledCount || status.SourceCount != 2 {
				t.Fatalf("同步状态有误: %+v", status)
			}

			before := referenceTableSnapshot(t, d, tc.dataset)
			got, err = tc.apply(hash)
			assertReferenceSyncResult(t, got, err, IndustryReferenceSyncResult{Skipped: true, Unchanged: 2})
			if current := referenceSyncStatus(t, store, tc.dataset.key); !current.LastSyncedAt.Equal(*status.LastSyncedAt) {
				t.Fatal("跳过同步不得改写上次同步时间")
			}
			if after := referenceTableSnapshot(t, d, tc.dataset); after != before {
				t.Fatal("哈希跳过写入了主数据")
			}

			got, err = tc.apply(hash, IndustryReferenceSyncOptions{Force: true})
			assertReferenceSyncResult(t, got, err, IndustryReferenceSyncResult{Unchanged: 2})
			if after := referenceTableSnapshot(t, d, tc.dataset); after != before {
				t.Fatal("强制复核不得写入内容相同的主数据")
			}
			if current := referenceSyncStatus(t, store, tc.dataset.key); !current.LastSyncedAt.After(*status.LastSyncedAt) {
				t.Fatal("实际执行同步后应刷新同步时间")
			}
		})
	}

	if airport := client.Airport.GetX(ctx, oldAirport.ID); stringValue(airport.CityNameZh) != "南通市" {
		t.Fatalf("机场既有中文城市名丢失: %+v", airport)
	}
	if saved := client.Port.GetX(ctx, oldPort.ID); !slices.Equal(saved.TransportModes, ports[0].TransportModes) {
		t.Fatalf("港口运输类型 JSON 数组有误: %v", saved.TransportModes)
	}
	if versions := client.AdministrativeRegion.Query().AllX(ctx); len(versions) != 2 ||
		stringValue(versions[0].SourceVersion) != version || stringValue(versions[1].SourceVersion) != version {
		t.Fatalf("行政区划记录应持久化快照版本: %+v", versions)
	}

	t.Run("手工来源冲突保留目录和元数据", func(t *testing.T) {
		attempts := []struct {
			dataset referenceDataset
			apply   func() (IndustryReferenceSyncResult, error)
		}{
			{portDataset, func() (IndustryReferenceSyncResult, error) {
				rows := append(slices.Clone(ports), PortSyncRecord{UNLocode: "CNMAN", NameEN: "Conflict", CountryCode: "CN", TransportModes: []string{"SEA"}})
				return store.ApplyPorts(ctx, source, "v2", "conflict", rows)
			}},
			{airportDataset, func() (IndustryReferenceSyncResult, error) {
				rows := append(slices.Clone(airports), AirportSyncRecord{IATACode: "MNL", NameEN: "Conflict", CountryCode: "PH"})
				return store.ApplyAirports(ctx, source, "v2", "conflict", rows)
			}},
			{airlineDataset, func() (IndustryReferenceSyncResult, error) {
				rows := append(slices.Clone(airlines), AirlineSyncRecord{IATACode: "SX", ICAOCode: optionalString("ZZZ"), NameEN: "Conflict", CountryCode: "CN"})
				return store.ApplyAirlines(ctx, source, "v2", "conflict", rows)
			}},
			{shippingLineDataset, func() (IndustryReferenceSyncResult, error) {
				rows := append(slices.Clone(lines), ShippingLineSyncRecord{SCACCode: "MAN", NameZH: "冲突", NameEN: "Conflict", CountryCode: "CN"})
				return store.ApplyShippingLinesWithMeta(ctx, source, "v2", "conflict", rows)
			}},
		}
		for _, attempt := range attempts {
			before := referenceTableSnapshot(t, d, attempt.dataset)
			got, err := attempt.apply()
			if err == nil || !strings.Contains(err.Error(), "manual") || got != (IndustryReferenceSyncResult{}) {
				t.Fatalf("%s 应拒绝手工来源冲突: %+v，%v", attempt.dataset.key, got, err)
			}
			if after := referenceTableSnapshot(t, d, attempt.dataset); after != before ||
				referenceSyncStatus(t, store, attempt.dataset.key).LastHash != hash {
				t.Fatalf("%s 来源冲突影响了目录或元数据", attempt.dataset.key)
			}
		}
	})

	t.Run("船司前缀只在集合变更时重写", func(t *testing.T) {
		prefixIDs := func(owner uuid.UUID) []uuid.UUID {
			return client.ShippingLineContainerPrefix.Query().Where(shippinglinecontainerprefix.ShippingLineIDEQ(owner)).
				Order(shippinglinecontainerprefix.ByPrefix()).IDsX(ctx)
		}
		unchangedPrefixIDs := prefixIDs(oldLine.ID)
		otherOwner := client.ShippingLineContainerPrefix.Query().Where(shippinglinecontainerprefix.PrefixEQ("MSKU")).OnlyX(ctx).ShippingLineID
		otherPrefixIDs := prefixIDs(otherOwner)
		changedRows := slices.Clone(lines)
		changedRows[0].NameZH = "中远海运集团"
		changedRows[0].ContainerPrefixes = []string{"CSNU", "COSU"}
		got, err := store.ApplyShippingLinesWithMeta(ctx, source, "v2", "new-name", changedRows)
		assertReferenceSyncResult(t, got, err, IndustryReferenceSyncResult{Updated: 1, Unchanged: 1})
		if !slices.Equal(prefixIDs(oldLine.ID), unchangedPrefixIDs) {
			t.Fatal("名称变化与前缀重排不应重写前缀")
		}
		changedRows[0].ContainerPrefixes = []string{"COXU"}
		got, err = store.ApplyShippingLinesWithMeta(ctx, source, "v3", "new-prefix", changedRows)
		assertReferenceSyncResult(t, got, err, IndustryReferenceSyncResult{Updated: 1, Unchanged: 1})
		if changed := client.ShippingLineContainerPrefix.Query().Where(shippinglinecontainerprefix.ShippingLineIDEQ(oldLine.ID)).OnlyX(ctx); changed.Prefix != "COXU" ||
			!slices.Equal(prefixIDs(otherOwner), otherPrefixIDs) {
			t.Fatal("应只更新受影响船司的箱号前缀")
		}
	})

	t.Run("船代允许额外同源行并保留人工修改", func(t *testing.T) {
		extra := client.MasterDataItem.Create().SetKind("shipping_agent").SetCode("HGJ-900").SetName("额外船代").
			SetSource(ShippingAgentSnapshotSource).SaveX(ctx)
		got, err := store.ApplyShippingAgentsWithMeta(ctx, version, hash, agents)
		assertReferenceSyncResult(t, got, err, IndustryReferenceSyncResult{Skipped: true, Unchanged: 2})
		extra.Update().SetEnabled(false).SetName("已由管理员改名").SaveX(ctx)
		before := referenceTableSnapshot(t, d, shippingAgentDataset)
		got, err = store.ApplyShippingAgentsWithMeta(ctx, version, hash, agents, IndustryReferenceSyncOptions{Force: true})
		assertReferenceSyncResult(t, got, err, IndustryReferenceSyncResult{Unchanged: 2})
		if referenceTableSnapshot(t, d, shippingAgentDataset) != before {
			t.Fatal("船代强制同步应保留人工修改和快照外记录")
		}
		got, err = store.ApplyShippingAgentsWithMeta(ctx, "empty", "empty", nil)
		assertReferenceSyncResult(t, got, err, IndustryReferenceSyncResult{})
		got, err = store.ApplyShippingAgentsWithMeta(ctx, "empty", "empty", nil)
		assertReferenceSyncResult(t, got, err, IndustryReferenceSyncResult{})
	})
}

func TestIndustryReferenceSyncBulkPostgres(t *testing.T) {
	d, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	ctx := t.Context()
	store := NewIndustryReferenceSyncStore(d)
	const source = "bulk-ports"
	rows := make([]PortSyncRecord, 1002)
	for i := range rows {
		rows[i] = PortSyncRecord{UNLocode: fmt.Sprintf("CN%03X", i), NameEN: "Bulk Port", NameZH: "批量港口", CountryCode: "CN", TransportModes: []string{"SEA"}, Enabled: true}
	}
	type syncOutcome struct {
		result IndustryReferenceSyncResult
		err    error
	}
	outcomes := make(chan syncOutcome, 2)
	for range 2 {
		go func() {
			got, err := store.ApplyPorts(ctx, source, "v1", "bulk-v1", rows[:1001])
			outcomes <- syncOutcome{got, err}
		}()
	}
	first, second := <-outcomes, <-outcomes
	if first.result.Skipped {
		first, second = second, first
	}
	assertReferenceSyncResult(t, first.result, first.err, IndustryReferenceSyncResult{Created: 1001})
	assertReferenceSyncResult(t, second.result, second.err, IndustryReferenceSyncResult{Skipped: true, Unchanged: 1001})

	changed := slices.Clone(rows[1:])
	changed[0].NameZH = "改名港口"
	got, err := store.ApplyPorts(ctx, source, "v2", "bulk-v2", changed)
	assertReferenceSyncResult(t, got, err, IndustryReferenceSyncResult{Created: 1, Updated: 1000, Disabled: 1})
	retired := d.db.Port.Query().Where(port.UnLocodeEQ(rows[0].UNLocode)).OnlyX(ctx)
	if status := referenceSyncStatus(t, store, DatasetPorts); retired.Enabled || status.TotalCount != 1002 || status.SourceCount != 1002 || status.EnabledCount != 1001 {
		t.Fatalf("停用或同步后计数有误: %+v", status)
	}

	// 模拟记录缺失和字段漂移，分别验证同源计数保护和强制修复。
	d.db.Port.Delete().Where(port.UnLocodeEQ(changed[1].UNLocode)).ExecX(ctx)
	got, err = store.ApplyPorts(ctx, source, "v2", "bulk-v2", changed)
	assertReferenceSyncResult(t, got, err, IndustryReferenceSyncResult{Created: 1, Unchanged: 1000})
	d.db.Port.Query().Where(port.UnLocodeEQ(changed[0].UNLocode)).OnlyX(ctx).Update().SetNameZh("漂移").SaveX(ctx)
	got, err = store.ApplyPorts(ctx, source, "v2", "bulk-v2", changed, IndustryReferenceSyncOptions{Force: true})
	assertReferenceSyncResult(t, got, err, IndustryReferenceSyncResult{Updated: 1, Unchanged: 1000})
	repaired := d.db.Port.Query().Where(port.UnLocodeEQ(changed[0].UNLocode)).OnlyX(ctx)
	if stringValue(repaired.NameZh) != changed[0].NameZH || repaired.SearchKeywords != searchtext.Build(changed[0].NameZH, changed[0].NameEN) ||
		!d.db.Port.GetX(ctx, retired.ID).UpdatedAt.Equal(retired.UpdatedAt) {
		t.Fatal("强制修复应更新目标字段和检索键，已停用的港口无需再次写入")
	}

	// 让元数据写入失败，验证此前已经执行的跨批次更新同样回滚。
	before := referenceTableSnapshot(t, d, portDataset)
	next := slices.Clone(changed)
	next[0].NameZH = "不应提交"
	if _, err := d.sqlDB.ExecContext(ctx, "ALTER TABLE industry_reference_sync_runs ADD CHECK (source_hash <> 'reject-run')"); err != nil {
		t.Fatal(err)
	}
	got, err = store.ApplyPorts(ctx, source, "v3", "reject-run", next)
	if err == nil || got != (IndustryReferenceSyncResult{}) || referenceTableSnapshot(t, d, portDataset) != before ||
		referenceSyncStatus(t, store, DatasetPorts).LastHash != "bulk-v2" {
		t.Fatalf("元数据写入失败时必须回滚各批次: %+v，%v", got, err)
	}
}

func TestIndustryReferenceSyncRequiresMigrationPostgres(t *testing.T) {
	// 只搜索隔离 Schema，避免删表后读到 public 中的同名表。
	d, cleanup := getIntegrationDataWithSearchPath(t)
	t.Cleanup(cleanup)
	ctx := t.Context()
	if _, err := d.sqlDB.ExecContext(ctx, "DROP TABLE industry_reference_sync_runs"); err != nil {
		t.Fatal(err)
	}
	store := NewIndustryReferenceSyncStore(d)
	if _, err := store.GetIndustryReferenceStatus(ctx); err == nil || !strings.Contains(err.Error(), "请先执行") {
		t.Fatalf("缺少同步元数据迁移时应清晰报错: %v", err)
	}
	if _, err := store.ApplyShippingAgentsWithMeta(ctx, "v1", "sha-v1", nil); err == nil || !strings.Contains(err.Error(), "请先执行") {
		t.Fatalf("未迁移时带指纹的同步应报错: %v", err)
	}
}

func assertReferenceSyncResult(t *testing.T, got IndustryReferenceSyncResult, err error, want IndustryReferenceSyncResult) {
	t.Helper()
	if err != nil || got != want {
		t.Fatalf("同步结果 = %+v，错误 = %v，期望 %+v", got, err, want)
	}
}

func referenceSyncStatus(t *testing.T, store *IndustryReferenceSyncStore, key string) IndustryReferenceDatasetStatus {
	t.Helper()
	statuses, err := store.GetIndustryReferenceStatus(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	for _, status := range statuses {
		if status.DatasetKey == key {
			return status
		}
	}
	t.Fatalf("未知数据集 %s", key)
	return IndustryReferenceDatasetStatus{}
}

func referenceTableSnapshot(t *testing.T, d *Data, dataset referenceDataset) string {
	t.Helper()
	query := fmt.Sprintf(`SELECT COALESCE(jsonb_agg(jsonb_build_array(row.xmin::text, to_jsonb(row)) ORDER BY row.id)::text, '[]')
		FROM %s AS row WHERE %s`, dataset.table, dataset.scope)
	var snapshot string
	if err := d.sqlDB.QueryRowContext(t.Context(), query).Scan(&snapshot); err != nil {
		t.Fatal(err)
	}
	return snapshot
}
