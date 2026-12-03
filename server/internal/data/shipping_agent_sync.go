package data

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/masterdataitem"
	"github.com/roncin/roncin-go-admin/server/internal/platform/searchtext"
)

const ShippingAgentSnapshotSource = "HGJ_SHIPPING_AGENTS_20261027"

// ShippingAgentSyncRecord 保留来源身份；外部整数 ID 只用于生成固定内部导入码。
type ShippingAgentSyncRecord struct {
	SourceID  int64  `json:"id"`
	Name      string `json:"value"`
	NameEN    string `json:"enValue"`
	SortOrder int    `json:"order"`
}

func (r ShippingAgentSyncRecord) Code() string { return fmt.Sprintf("HGJ-%d", r.SourceID) }

// ApplyShippingAgents 只补缺；唯一索引解决并发重复导入，已存在的船代由管理员维护。
func (s *IndustryReferenceSyncStore) ApplyShippingAgents(ctx context.Context, rows []ShippingAgentSyncRecord) (int, error) {
	result, err := s.ApplyShippingAgentsWithMeta(ctx, "", "", rows)
	return result.Created, err
}

const shippingAgentSyncColumns = "code text, kind text, name text, name_en text, sort_order bigint, source text, enabled bool, search_keywords text"

func (s *IndustryReferenceSyncStore) ApplyShippingAgentsWithMeta(ctx context.Context, sourceVersion, sourceHash string, rows []ShippingAgentSyncRecord, opts ...IndustryReferenceSyncOptions) (IndustryReferenceSyncResult, error) {
	meta := referenceSyncMeta{ShippingAgentSnapshotSource, sourceVersion, sourceHash}
	return s.syncReferenceDataset(ctx, shippingAgentDataset, meta, opts, func(tx *ent.Tx) (IndustryReferenceSyncResult, error) {
		existingCodes, err := tx.MasterDataItem.Query().Where(masterdataitem.KindEQ(masterdataitem.KindShippingAgent)).
			Select(masterdataitem.FieldCode).Strings(ctx)
		if err != nil {
			return IndustryReferenceSyncResult{}, fmt.Errorf("查询现有船代失败: %w", err)
		}
		existing := make(map[string]struct{}, len(existingCodes))
		for _, code := range existingCodes {
			existing[code] = struct{}{}
		}
		toCreate := make([]referenceBatchRow, 0, len(rows))
		seen := make(map[string]struct{}, len(rows))
		for _, row := range rows {
			code := row.Code()
			if _, duplicate := seen[code]; duplicate {
				continue
			}
			seen[code] = struct{}{}
			if _, exists := existing[code]; exists {
				continue
			}
			if err := errors.Join(masterdataitem.NameValidator(row.Name), masterdataitem.NameEnValidator(row.NameEN)); err != nil {
				return IndustryReferenceSyncResult{}, fmt.Errorf("船代 %s 名称无效: %w", code, err)
			}
			values := []any{string(masterdataitem.KindShippingAgent), row.Name, row.NameEN, row.SortOrder, meta.source, true,
				searchtext.Build(row.Name, row.NameEN)}
			toCreate = append(toCreate, referenceBatchRow{uuid.Must(uuid.NewV7()), code, values})
		}
		query := referenceBatchInsert(masterdataitem.Table, shippingAgentSyncColumns) + " ON CONFLICT (kind, code) DO NOTHING"
		created, err := execReferenceBatch(ctx, tx, query, shippingAgentSyncColumns, toCreate)
		if err != nil {
			return IndustryReferenceSyncResult{}, fmt.Errorf("补齐船代公共主数据失败: %w", err)
		}
		return IndustryReferenceSyncResult{Created: created, Unchanged: len(seen) - created}, nil
	})
}
