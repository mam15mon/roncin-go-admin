package data

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"reflect"
	"slices"
	"sort"
	"strings"

	"github.com/google/uuid"

	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/administrativeregion"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/airline"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/airport"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/port"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/shippingline"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/shippinglinecontainerprefix"
	"github.com/roncin/roncin-go-admin/server/internal/platform/searchtext"
)

type AirlineSyncRecord struct {
	IATACode    string
	ICAOCode    *string
	AWBPrefix   *string
	NameZH      *string
	NameEN      string
	CountryCode string
	CargoOnly   bool
	Enabled     bool
}

type AirportSyncRecord struct {
	IATACode    string
	ICAOCode    *string
	NameZH      string
	NameEN      string
	CityNameEN  *string
	CountryCode string
	Enabled     bool
}

type PortSyncRecord struct {
	UNLocode       string
	NameZH         string
	NameEN         string
	CountryCode    string
	TransportModes []string
	Enabled        bool
}

type ShippingLineSyncRecord struct {
	SCACCode          string
	NameZH            string
	NameEN            string
	CountryCode       string
	TrackingURL       *string
	Alliance          *string
	ContainerPrefixes []string
	Enabled           bool
}

type AdministrativeRegionSyncRecord struct {
	Code          string
	Name          string
	Level         int
	ParentCode    *string
	RegionType    *string
	SourceVersion string
}

type IndustryReferenceSyncConflict struct {
	Code    string
	Message string
}

type IndustryReferenceSyncResult struct {
	Created   int
	Updated   int
	Disabled  int
	Unchanged int
	Skipped   bool
}

// IndustryReferenceSyncStore 行业参考大数据同步存储。A 型实体（航司/船司）直写全局行，
// 港口、机场同步到全局公共目录，不按公司拆分。
type IndustryReferenceSyncStore struct{ data *Data }

func NewIndustryReferenceSyncStore(data *Data) *IndustryReferenceSyncStore {
	return &IndustryReferenceSyncStore{data: data}
}

func (s *IndustryReferenceSyncStore) CheckAirlines(ctx context.Context, source string, rows []AirlineSyncRecord) ([]IndustryReferenceSyncConflict, error) {
	client, err := s.data.client(ctx)
	if err != nil {
		return nil, err
	}
	items, err := client.Airline.Query().All(ctx)
	if err != nil {
		return nil, fmt.Errorf("查询现有航司失败: %w", err)
	}
	return airlineSyncConflicts(items, source, rows), nil
}

func (s *IndustryReferenceSyncStore) CheckAirports(ctx context.Context, source string, rows []AirportSyncRecord) ([]IndustryReferenceSyncConflict, error) {
	client, err := s.data.client(ctx)
	if err != nil {
		return nil, err
	}
	items, err := client.Airport.Query().All(ctx)
	if err != nil {
		return nil, fmt.Errorf("查询现有机场失败: %w", err)
	}
	return airportSyncConflicts(items, source, rows), nil
}

func (s *IndustryReferenceSyncStore) CheckPorts(ctx context.Context, source string, rows []PortSyncRecord) ([]IndustryReferenceSyncConflict, error) {
	client, err := s.data.client(ctx)
	if err != nil {
		return nil, err
	}
	items, err := client.Port.Query().All(ctx)
	if err != nil {
		return nil, fmt.Errorf("查询现有港口失败: %w", err)
	}
	return portSyncConflicts(items, source, rows), nil
}

func (s *IndustryReferenceSyncStore) CheckShippingLines(ctx context.Context, source string, rows []ShippingLineSyncRecord) ([]IndustryReferenceSyncConflict, error) {
	client, err := s.data.client(ctx)
	if err != nil {
		return nil, err
	}
	items, err := client.ShippingLine.Query().All(ctx)
	if err != nil {
		return nil, fmt.Errorf("查询现有船公司失败: %w", err)
	}
	return shippingLineSyncConflicts(items, source, rows), nil
}

func airlineSyncConflicts(items []*ent.Airline, source string, rows []AirlineSyncRecord) []IndustryReferenceSyncConflict {
	byCode := make(map[string]*ent.Airline, len(items))
	byICAO := make(map[string]*ent.Airline, len(items))
	byAWB := make(map[string]*ent.Airline, len(items))
	for _, item := range items {
		byCode[item.IataCode] = item
		if item.IcaoCode != nil {
			byICAO[*item.IcaoCode] = item
		}
		if item.AwbPrefix != nil {
			byAWB[*item.AwbPrefix] = item
		}
	}
	conflicts := make([]IndustryReferenceSyncConflict, 0)
	for _, row := range rows {
		if existing := byCode[row.IATACode]; existing != nil && referenceSourceConflicts(existing.Source, source) {
			conflicts = append(conflicts, IndustryReferenceSyncConflict{Code: row.IATACode, Message: fmt.Sprintf("IATA 已由来源 %s 占用", existing.Source)})
		}
		if row.ICAOCode != nil && *row.ICAOCode != "" {
			if existing := byICAO[*row.ICAOCode]; existing != nil && existing.IataCode != row.IATACode && referenceSourceConflicts(existing.Source, source) {
				conflicts = append(conflicts, IndustryReferenceSyncConflict{Code: row.IATACode, Message: fmt.Sprintf("ICAO %s 已被航司 %s 的来源 %s 占用", *row.ICAOCode, existing.IataCode, existing.Source)})
			}
		}
		if row.AWBPrefix != nil && *row.AWBPrefix != "" {
			if existing := byAWB[*row.AWBPrefix]; existing != nil && existing.IataCode != row.IATACode && referenceSourceConflicts(existing.Source, source) {
				conflicts = append(conflicts, IndustryReferenceSyncConflict{Code: row.IATACode, Message: fmt.Sprintf("AWB 前缀 %s 已被航司 %s 的来源 %s 占用", *row.AWBPrefix, existing.IataCode, existing.Source)})
			}
		}
	}
	sort.Slice(conflicts, func(i, j int) bool {
		if conflicts[i].Code == conflicts[j].Code {
			return conflicts[i].Message < conflicts[j].Message
		}
		return conflicts[i].Code < conflicts[j].Code
	})
	return conflicts
}

func airportSyncConflicts(items []*ent.Airport, source string, rows []AirportSyncRecord) []IndustryReferenceSyncConflict {
	byCode := make(map[string]*ent.Airport, len(items))
	byICAO := make(map[string]*ent.Airport, len(items))
	for _, item := range items {
		byCode[item.IataCode] = item
		if item.IcaoCode != nil {
			byICAO[*item.IcaoCode] = item
		}
	}
	conflicts := make([]IndustryReferenceSyncConflict, 0)
	for _, row := range rows {
		if existing := byCode[row.IATACode]; existing != nil && referenceSourceConflicts(existing.Source, source) {
			conflicts = append(conflicts, IndustryReferenceSyncConflict{Code: row.IATACode, Message: fmt.Sprintf("IATA 已由来源 %s 占用", existing.Source)})
		}
		if row.ICAOCode == nil {
			continue
		}
		if existing := byICAO[*row.ICAOCode]; existing != nil && existing.IataCode != row.IATACode && referenceSourceConflicts(existing.Source, source) {
			conflicts = append(conflicts, IndustryReferenceSyncConflict{Code: row.IATACode, Message: fmt.Sprintf("ICAO %s 已被机场 %s 的来源 %s 占用", *row.ICAOCode, existing.IataCode, existing.Source)})
		}
	}
	sort.Slice(conflicts, func(i, j int) bool {
		if conflicts[i].Code == conflicts[j].Code {
			return conflicts[i].Message < conflicts[j].Message
		}
		return conflicts[i].Code < conflicts[j].Code
	})
	return conflicts
}

func portSyncConflicts(items []*ent.Port, source string, rows []PortSyncRecord) []IndustryReferenceSyncConflict {
	byCode := make(map[string]*ent.Port, len(items))
	for _, item := range items {
		byCode[item.UnLocode] = item
	}
	conflicts := make([]IndustryReferenceSyncConflict, 0)
	for _, row := range rows {
		if existing := byCode[row.UNLocode]; existing != nil && referenceSourceConflicts(existing.Source, source) {
			conflicts = append(conflicts, IndustryReferenceSyncConflict{Code: row.UNLocode, Message: fmt.Sprintf("UN/LOCODE 已由来源 %s 占用", existing.Source)})
		}
	}
	sort.Slice(conflicts, func(i, j int) bool { return conflicts[i].Code < conflicts[j].Code })
	return conflicts
}

func shippingLineSyncConflicts(items []*ent.ShippingLine, source string, rows []ShippingLineSyncRecord) []IndustryReferenceSyncConflict {
	byCode := make(map[string]*ent.ShippingLine, len(items))
	for _, item := range items {
		byCode[item.ScacCode] = item
	}
	conflicts := make([]IndustryReferenceSyncConflict, 0)
	for _, row := range rows {
		if existing := byCode[row.SCACCode]; existing != nil && referenceSourceConflicts(existing.Source, source) {
			conflicts = append(conflicts, IndustryReferenceSyncConflict{Code: row.SCACCode, Message: fmt.Sprintf("SCAC 已由来源 %s 占用", existing.Source)})
		}
	}
	sort.Slice(conflicts, func(i, j int) bool { return conflicts[i].Code < conflicts[j].Code })
	return conflicts
}

func referenceSourceConflicts(existing, source string) bool {
	return existing != source && existing != "dev-seed"
}

type referenceBatchRow struct {
	id     uuid.UUID
	code   string
	values []any
}

type referenceBatch struct {
	toCreate, toUpdate []referenceBatchRow
	toDisable          map[string]uuid.UUID
	seen               map[string]struct{}
	result             IndustryReferenceSyncResult
}

func newReferenceBatch(rowCount int) *referenceBatch {
	return &referenceBatch{toDisable: make(map[string]uuid.UUID), seen: make(map[string]struct{}, rowCount)}
}

func (b *referenceBatch) add(code string, id uuid.UUID, before, after []any, relatedChanged bool) (uuid.UUID, error) {
	if _, exists := b.seen[code]; exists {
		return uuid.Nil, fmt.Errorf("同步快照包含重复代码 %s", code)
	}
	b.seen[code] = struct{}{}
	delete(b.toDisable, code)
	switch {
	case id == uuid.Nil:
		id = uuid.Must(uuid.NewV7())
		b.toCreate = append(b.toCreate, referenceBatchRow{id, code, after})
		b.result.Created++
	case !reflect.DeepEqual(before, after):
		b.toUpdate = append(b.toUpdate, referenceBatchRow{id, code, after})
		b.result.Updated++
	case relatedChanged:
		b.result.Updated++
	default:
		b.result.Unchanged++
	}
	return id, nil
}

func (b *referenceBatch) write(ctx context.Context, tx *ent.Tx, dataset referenceDataset, columns string) (IndustryReferenceSyncResult, error) {
	if _, err := execReferenceBatch(ctx, tx, referenceBatchUpdate(dataset.table, columns), columns, b.toUpdate); err != nil {
		return IndustryReferenceSyncResult{}, fmt.Errorf("批量更新 %s 失败: %w", dataset.key, err)
	}
	if _, err := execReferenceBatch(ctx, tx, referenceBatchInsert(dataset.table, columns), columns, b.toCreate); err != nil {
		return IndustryReferenceSyncResult{}, fmt.Errorf("批量新增 %s 失败: %w", dataset.key, err)
	}
	if len(b.toDisable) == 0 {
		return b.result, nil
	}
	query := "UPDATE " + dataset.table + " SET enabled = false, updated_at = CURRENT_TIMESTAMP WHERE id = ANY($1::uuid[])"
	res, err := tx.ExecContext(ctx, query, slices.Collect(maps.Values(b.toDisable)))
	if err != nil {
		return IndustryReferenceSyncResult{}, fmt.Errorf("批量停用 %s 失败: %w", dataset.key, err)
	}
	disabled, err := res.RowsAffected()
	b.result.Disabled = int(disabled)
	return b.result, err
}

// 列定义只取自下方各数据集的常量。文本用 text 解码，赋值时由目标列校验长度。
func referenceBatchColumns(columns string) []string {
	fields := strings.Split(columns, ", ")
	for i, field := range fields {
		fields[i], _, _ = strings.Cut(field, " ")
	}
	return fields
}

func referenceBatchInsert(table, columns string) string {
	names := strings.Join(referenceBatchColumns(columns), ", ")
	return fmt.Sprintf(`INSERT INTO %s (id, %s, created_at, updated_at)
		SELECT id, %s, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
		FROM jsonb_to_recordset($1::jsonb) AS input(id uuid, %s)`, table, names, names, columns)
}

func referenceBatchUpdate(table, columns string) string {
	names := referenceBatchColumns(columns)[1:]
	for i, field := range names {
		names[i] = field + " = input." + field
	}
	return fmt.Sprintf(`UPDATE %s AS current SET %s, updated_at = CURRENT_TIMESTAMP
		FROM jsonb_to_recordset($1::jsonb) AS input(id uuid, %s)
		WHERE current.id = input.id`, table, strings.Join(names, ", "), columns)
}

func execReferenceBatch(ctx context.Context, tx *ent.Tx, query, columns string, rows []referenceBatchRow) (int, error) {
	names := referenceBatchColumns(columns)
	count := 0
	for batch := range slices.Chunk(rows, 500) {
		records := make([]map[string]any, 0, len(batch))
		for _, row := range batch {
			record := make(map[string]any, len(names)+1)
			record["id"] = row.id
			record[names[0]] = row.code
			for i, value := range row.values {
				record[names[i+1]] = value
			}
			records = append(records, record)
		}
		payload, err := json.Marshal(records)
		if err != nil {
			return 0, err
		}
		result, err := tx.ExecContext(ctx, query, payload)
		if err != nil {
			return 0, err
		}
		affected, err := result.RowsAffected()
		if err != nil {
			return 0, err
		}
		count += int(affected)
	}
	return count, nil
}

func prepareReferenceBatch[E any, R any](items []*E, source string, rows []R,
	identity func(*E) (string, string, uuid.UUID, bool), conflicts func([]*E, string, []R) []IndustryReferenceSyncConflict,
) (map[string]*E, *referenceBatch, error) {
	if conflicts != nil {
		found := conflicts(items, source, rows)
		if len(found) > 0 {
			return nil, nil, fmt.Errorf("同步存在 %d 条数据库冲突，代码 %s: %s", len(found), found[0].Code, found[0].Message)
		}
	}
	byCode := make(map[string]*E, len(items))
	batch := newReferenceBatch(len(rows))
	for _, item := range items {
		code, itemSource, id, enabled := identity(item)
		byCode[code] = item
		if itemSource == source && enabled {
			batch.toDisable[code] = id
		}
	}
	return byCode, batch, nil
}

const airportSyncColumns = "iata_code text, icao_code text, name_zh text, name_en text, city_name_en text, country_code text, source text, source_version text, source_hash text, enabled bool, search_keywords text"

func (s *IndustryReferenceSyncStore) ApplyAirports(ctx context.Context, source, sourceVersion, sourceHash string, rows []AirportSyncRecord, opts ...IndustryReferenceSyncOptions) (IndustryReferenceSyncResult, error) {
	return s.syncReferenceDataset(ctx, airportDataset, referenceSyncMeta{source, sourceVersion, sourceHash}, opts, func(tx *ent.Tx) (IndustryReferenceSyncResult, error) {
		items, err := tx.Airport.Query().All(ctx)
		if err != nil {
			return IndustryReferenceSyncResult{}, fmt.Errorf("查询现有机场失败: %w", err)
		}
		byCode, batch, err := prepareReferenceBatch(items, source, rows, func(item *ent.Airport) (string, string, uuid.UUID, bool) {
			return item.IataCode, item.Source, item.ID, item.Enabled
		}, airportSyncConflicts)
		if err != nil {
			return IndustryReferenceSyncResult{}, err
		}
		for _, row := range rows {
			if err := airport.NameEnValidator(row.NameEN); err != nil {
				return IndustryReferenceSyncResult{}, fmt.Errorf("机场 %s 英文名称无效: %w", row.IATACode, err)
			}
			var id uuid.UUID
			var before []any
			var cityZH *string
			cityEN := row.CityNameEN
			if old := byCode[row.IATACode]; old != nil {
				id, cityZH = old.ID, old.CityNameZh
				if cityEN == nil {
					cityEN = old.CityNameEn
				}
				before = []any{old.IcaoCode, old.NameZh, old.NameEn, old.CityNameEn, old.CountryCode,
					old.Source, old.SourceVersion, old.SourceHash, old.Enabled, old.SearchKeywords}
			}
			after := []any{row.ICAOCode, &row.NameZH, row.NameEN, cityEN, row.CountryCode, source, &sourceVersion, &sourceHash, row.Enabled,
				searchtext.Build(row.NameZH, row.NameEN, stringValue(cityZH), stringValue(cityEN))}
			if _, err := batch.add(row.IATACode, id, before, after, false); err != nil {
				return IndustryReferenceSyncResult{}, err
			}
		}
		return batch.write(ctx, tx, airportDataset, airportSyncColumns)
	})
}

const airlineSyncColumns = "iata_code text, icao_code text, awb_prefix text, name_zh text, name_en text, country_code text, cargo_only bool, source text, source_version text, source_hash text, enabled bool, search_keywords text"

func (s *IndustryReferenceSyncStore) ApplyAirlines(ctx context.Context, source, sourceVersion, sourceHash string, rows []AirlineSyncRecord, opts ...IndustryReferenceSyncOptions) (IndustryReferenceSyncResult, error) {
	return s.syncReferenceDataset(ctx, airlineDataset, referenceSyncMeta{source, sourceVersion, sourceHash}, opts, func(tx *ent.Tx) (IndustryReferenceSyncResult, error) {
		items, err := tx.Airline.Query().All(ctx)
		if err != nil {
			return IndustryReferenceSyncResult{}, fmt.Errorf("查询现有航司失败: %w", err)
		}
		byCode, batch, err := prepareReferenceBatch(items, source, rows, func(item *ent.Airline) (string, string, uuid.UUID, bool) {
			return item.IataCode, item.Source, item.ID, item.Enabled
		}, airlineSyncConflicts)
		if err != nil {
			return IndustryReferenceSyncResult{}, err
		}
		for _, row := range rows {
			if err := airline.NameEnValidator(row.NameEN); err != nil {
				return IndustryReferenceSyncResult{}, fmt.Errorf("航司 %s 英文名称无效: %w", row.IATACode, err)
			}
			var id uuid.UUID
			var before []any
			nameZH := stringValue(row.NameZH)
			if old := byCode[row.IATACode]; old != nil {
				id = old.ID
				if nameZH == "" {
					nameZH = stringValue(old.NameZh)
				}
				before = []any{old.IcaoCode, old.AwbPrefix, old.NameZh, old.NameEn, old.CountryCode, old.CargoOnly,
					old.Source, old.SourceVersion, old.SourceHash, old.Enabled, old.SearchKeywords}
			}
			after := []any{optionalString(stringValue(row.ICAOCode)), optionalString(stringValue(row.AWBPrefix)), optionalString(nameZH), row.NameEN, row.CountryCode, row.CargoOnly,
				source, &sourceVersion, &sourceHash, row.Enabled, searchtext.Build(nameZH, row.NameEN)}
			if _, err := batch.add(row.IATACode, id, before, after, false); err != nil {
				return IndustryReferenceSyncResult{}, err
			}
		}
		return batch.write(ctx, tx, airlineDataset, airlineSyncColumns)
	})
}

const portSyncColumns = "un_locode text, name_zh text, name_en text, country_code text, transport_modes jsonb, source text, source_version text, source_hash text, enabled bool, search_keywords text"

func (s *IndustryReferenceSyncStore) ApplyPorts(ctx context.Context, source, sourceVersion, sourceHash string, rows []PortSyncRecord, opts ...IndustryReferenceSyncOptions) (IndustryReferenceSyncResult, error) {
	return s.syncReferenceDataset(ctx, portDataset, referenceSyncMeta{source, sourceVersion, sourceHash}, opts, func(tx *ent.Tx) (IndustryReferenceSyncResult, error) {
		items, err := tx.Port.Query().All(ctx)
		if err != nil {
			return IndustryReferenceSyncResult{}, fmt.Errorf("查询现有港口失败: %w", err)
		}
		byCode, batch, err := prepareReferenceBatch(items, source, rows, func(item *ent.Port) (string, string, uuid.UUID, bool) {
			return item.UnLocode, item.Source, item.ID, item.Enabled
		}, portSyncConflicts)
		if err != nil {
			return IndustryReferenceSyncResult{}, err
		}
		for _, row := range rows {
			if err := port.NameEnValidator(row.NameEN); err != nil {
				return IndustryReferenceSyncResult{}, fmt.Errorf("港口 %s 英文名称无效: %w", row.UNLocode, err)
			}
			var id uuid.UUID
			var before []any
			if old := byCode[row.UNLocode]; old != nil {
				id = old.ID
				before = []any{old.NameZh, old.NameEn, old.CountryCode, old.TransportModes,
					old.Source, old.SourceVersion, old.SourceHash, old.Enabled, old.SearchKeywords}
			}
			modes := row.TransportModes
			if modes == nil {
				modes = []string{}
			}
			after := []any{&row.NameZH, row.NameEN, row.CountryCode, modes, source, &sourceVersion, &sourceHash, row.Enabled,
				searchtext.Build(row.NameZH, row.NameEN)}
			if _, err := batch.add(row.UNLocode, id, before, after, false); err != nil {
				return IndustryReferenceSyncResult{}, err
			}
		}
		return batch.write(ctx, tx, portDataset, portSyncColumns)
	})
}

const shippingLineSyncColumns = "scac_code text, name_zh text, name_en text, country_code text, tracking_url text, alliance text, source text, enabled bool, search_keywords text"
const shippingPrefixColumns = "prefix text, shipping_line_id uuid"

func (s *IndustryReferenceSyncStore) ApplyShippingLines(ctx context.Context, source string, rows []ShippingLineSyncRecord, opts ...IndustryReferenceSyncOptions) (IndustryReferenceSyncResult, error) {
	return s.ApplyShippingLinesWithMeta(ctx, source, "", "", rows, opts...)
}

func (s *IndustryReferenceSyncStore) ApplyShippingLinesWithMeta(ctx context.Context, source, sourceVersion, sourceHash string, rows []ShippingLineSyncRecord, opts ...IndustryReferenceSyncOptions) (IndustryReferenceSyncResult, error) {
	return s.syncReferenceDataset(ctx, shippingLineDataset, referenceSyncMeta{source, sourceVersion, sourceHash}, opts, func(tx *ent.Tx) (IndustryReferenceSyncResult, error) {
		items, err := tx.ShippingLine.Query().WithContainerPrefixes(func(q *ent.ShippingLineContainerPrefixQuery) {
			q.Order(shippinglinecontainerprefix.ByPrefix())
		}).All(ctx)
		if err != nil {
			return IndustryReferenceSyncResult{}, fmt.Errorf("查询现有船公司失败: %w", err)
		}
		byCode, batch, err := prepareReferenceBatch(items, source, rows, func(item *ent.ShippingLine) (string, string, uuid.UUID, bool) {
			return item.ScacCode, item.Source, item.ID, item.Enabled
		}, shippingLineSyncConflicts)
		if err != nil {
			return IndustryReferenceSyncResult{}, err
		}
		var replacePrefixes []uuid.UUID
		var newPrefixes []referenceBatchRow
		for _, row := range rows {
			if err := errors.Join(shippingline.NameZhValidator(row.NameZH), shippingline.NameEnValidator(row.NameEN)); err != nil {
				return IndustryReferenceSyncResult{}, fmt.Errorf("船公司 %s 名称无效: %w", row.SCACCode, err)
			}
			var id uuid.UUID
			var before []any
			var existingPrefixes []string
			if old := byCode[row.SCACCode]; old != nil {
				id = old.ID
				before = []any{old.NameZh, old.NameEn, old.CountryCode, old.TrackingURL, old.Alliance, old.Source, old.Enabled, old.SearchKeywords}
				for _, prefix := range old.Edges.ContainerPrefixes {
					existingPrefixes = append(existingPrefixes, prefix.Prefix)
				}
			}
			wantPrefixes := slices.Sorted(slices.Values(row.ContainerPrefixes))
			prefixesChanged := !slices.Equal(existingPrefixes, wantPrefixes)
			if prefixesChanged && id != uuid.Nil {
				replacePrefixes = append(replacePrefixes, id)
			}
			after := []any{row.NameZH, row.NameEN, row.CountryCode, optionalString(stringValue(row.TrackingURL)), optionalString(stringValue(row.Alliance)),
				source, row.Enabled, searchtext.Build(row.NameZH, row.NameEN)}
			id, err = batch.add(row.SCACCode, id, before, after, prefixesChanged)
			if err != nil {
				return IndustryReferenceSyncResult{}, err
			}
			if prefixesChanged {
				for _, prefix := range wantPrefixes {
					newPrefixes = append(newPrefixes, referenceBatchRow{uuid.Must(uuid.NewV7()), prefix, []any{id}})
				}
			}
		}
		result, err := batch.write(ctx, tx, shippingLineDataset, shippingLineSyncColumns)
		if err != nil {
			return IndustryReferenceSyncResult{}, err
		}
		if len(replacePrefixes) > 0 {
			if _, err := tx.ExecContext(ctx, "DELETE FROM shipping_line_container_prefixes WHERE shipping_line_id = ANY($1::uuid[])", replacePrefixes); err != nil {
				return IndustryReferenceSyncResult{}, fmt.Errorf("删除已变更的船公司前缀失败: %w", err)
			}
		}
		if _, err := execReferenceBatch(ctx, tx, referenceBatchInsert(shippinglinecontainerprefix.Table, shippingPrefixColumns), shippingPrefixColumns, newPrefixes); err != nil {
			return IndustryReferenceSyncResult{}, fmt.Errorf("批量新增船公司前缀失败: %w", err)
		}
		return result, nil
	})
}

const regionSyncColumns = "code text, name text, level bigint, parent_code text, region_type text, source text, source_version text, enabled bool, search_keywords text"

func (s *IndustryReferenceSyncStore) ApplyAdministrativeRegions(ctx context.Context, source string, rows []AdministrativeRegionSyncRecord, opts ...IndustryReferenceSyncOptions) (IndustryReferenceSyncResult, error) {
	return s.ApplyAdministrativeRegionsWithMeta(ctx, source, "", "", rows, opts...)
}

func (s *IndustryReferenceSyncStore) ApplyAdministrativeRegionsWithMeta(ctx context.Context, source, sourceVersion, sourceHash string, rows []AdministrativeRegionSyncRecord, opts ...IndustryReferenceSyncOptions) (IndustryReferenceSyncResult, error) {
	return s.syncReferenceDataset(ctx, regionDataset, referenceSyncMeta{source, sourceVersion, sourceHash}, opts, func(tx *ent.Tx) (IndustryReferenceSyncResult, error) {
		items, err := tx.AdministrativeRegion.Query().All(ctx)
		if err != nil {
			return IndustryReferenceSyncResult{}, fmt.Errorf("查询现有行政区划失败: %w", err)
		}
		byCode, batch, err := prepareReferenceBatch(items, source, rows, func(item *ent.AdministrativeRegion) (string, string, uuid.UUID, bool) {
			return item.Code, item.Source, item.ID, item.Enabled
		}, nil)
		if err != nil {
			return IndustryReferenceSyncResult{}, err
		}
		for _, row := range rows {
			if sourceVersion != "" {
				row.SourceVersion = sourceVersion
			}
			if err := validateRegionSyncRow(source, row); err != nil {
				return IndustryReferenceSyncResult{}, fmt.Errorf("行政区划 %s 无效: %w", row.Code, err)
			}
			var id uuid.UUID
			var before []any
			if old := byCode[row.Code]; old != nil {
				id = old.ID
				before = []any{old.Name, old.Level, old.ParentCode, old.RegionType, old.Source, old.SourceVersion, old.Enabled, old.SearchKeywords}
			}
			after := []any{row.Name, row.Level, row.ParentCode, row.RegionType, source, &row.SourceVersion, true, searchtext.Build(row.Name)}
			if _, err := batch.add(row.Code, id, before, after, false); err != nil {
				return IndustryReferenceSyncResult{}, err
			}
		}
		return batch.write(ctx, tx, regionDataset, regionSyncColumns)
	})
}

func validateRegionSyncRow(source string, row AdministrativeRegionSyncRecord) error {
	err := errors.Join(administrativeregion.CodeValidator(row.Code), administrativeregion.NameValidator(row.Name),
		administrativeregion.LevelValidator(row.Level), administrativeregion.SourceValidator(source),
		administrativeregion.SourceVersionValidator(row.SourceVersion))
	if row.ParentCode != nil {
		err = errors.Join(err, administrativeregion.ParentCodeValidator(*row.ParentCode))
	}
	if row.RegionType != nil {
		err = errors.Join(err, administrativeregion.RegionTypeValidator(*row.RegionType))
	}
	return err
}
