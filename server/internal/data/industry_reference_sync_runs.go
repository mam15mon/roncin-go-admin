package data

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
)

const (
	DatasetShippingAgents = "shipping-agents"
	DatasetShippingLines  = "shipping-lines"
	DatasetPorts          = "ports"
	DatasetAirlines       = "airlines"
	DatasetAirports       = "airports"
	DatasetRegions        = "regions"
)

type IndustryReferenceSyncOptions struct {
	Force bool
}

type IndustryReferenceDatasetStatus struct {
	DatasetKey   string
	TotalCount   int
	EnabledCount int
	SourceCount  int
	LastSource   string
	LastVersion  string
	LastHash     string
	LastSyncedAt *time.Time
}

type referenceDataset struct {
	key, table, scope string
}

var (
	shippingAgentDataset = referenceDataset{DatasetShippingAgents, "master_data_items", "kind = 'shipping_agent'"}
	shippingLineDataset  = referenceDataset{DatasetShippingLines, "shipping_lines", "TRUE"}
	portDataset          = referenceDataset{DatasetPorts, "ports", "TRUE"}
	airlineDataset       = referenceDataset{DatasetAirlines, "airlines", "TRUE"}
	airportDataset       = referenceDataset{DatasetAirports, "airports", "TRUE"}
	regionDataset        = referenceDataset{DatasetRegions, "administrative_regions", "TRUE"}
)

// GetIndustryReferenceStatus 在同一个查询快照中读取六个目录及上次同步的元数据。
func (s *IndustryReferenceSyncStore) GetIndustryReferenceStatus(ctx context.Context) ([]IndustryReferenceDatasetStatus, error) {
	client, err := s.data.client(ctx)
	if err != nil {
		return nil, err
	}
	datasets := [...]referenceDataset{shippingAgentDataset, shippingLineDataset, portDataset, airlineDataset, airportDataset, regionDataset}
	queries := make([]string, 0, len(datasets))
	keys := make([]any, 0, len(datasets))
	for i, dataset := range datasets {
		keys = append(keys, dataset.key)
		queries = append(queries, fmt.Sprintf(`
			SELECT %d AS position, dataset.key, counts.*,
			       COALESCE(run.source, ''), COALESCE(run.source_version, ''), COALESCE(run.source_hash, ''), run.synced_at
			FROM (SELECT $%d::text AS key) AS dataset
			LEFT JOIN industry_reference_sync_runs AS run ON run.dataset_key = dataset.key
			CROSS JOIN LATERAL (
				SELECT count(*), count(*) FILTER (WHERE enabled), count(*) FILTER (WHERE source = run.source)
				FROM %s WHERE %s
			) AS counts`, i, i+1, dataset.table, dataset.scope))
	}
	rows, err := client.QueryContext(ctx, strings.Join(queries, " UNION ALL ")+" ORDER BY position", keys...)
	if err != nil {
		return nil, referenceSyncRunsError("读取行业参考主数据同步状态", err)
	}
	defer rows.Close()
	statuses := make([]IndustryReferenceDatasetStatus, 0, len(datasets))
	for rows.Next() {
		var status IndustryReferenceDatasetStatus
		var position int
		if err := rows.Scan(&position, &status.DatasetKey, &status.TotalCount, &status.EnabledCount, &status.SourceCount,
			&status.LastSource, &status.LastVersion, &status.LastHash, &status.LastSyncedAt); err != nil {
			return nil, fmt.Errorf("解析行业参考主数据同步状态失败: %w", err)
		}
		statuses = append(statuses, status)
	}
	if err := rows.Err(); err != nil {
		return nil, referenceSyncRunsError("读取行业参考主数据同步状态", err)
	}
	return statuses, nil
}

type referenceSyncMeta struct {
	source, version, hash string
}

func (s *IndustryReferenceSyncStore) syncReferenceDataset(ctx context.Context, dataset referenceDataset, meta referenceSyncMeta,
	opts []IndustryReferenceSyncOptions, apply func(*ent.Tx) (IndustryReferenceSyncResult, error),
) (IndustryReferenceSyncResult, error) {
	var result IndustryReferenceSyncResult
	err := s.data.WithTx(ctx, func(tx *ent.Tx) error {
		// 同一数据集串行执行，首次同步也能锁住尚不存在的元数据行。
		if _, err := tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", "industry-reference-sync:"+dataset.key); err != nil {
			return fmt.Errorf("锁定数据集 %s 失败: %w", dataset.key, err)
		}
		force := slices.ContainsFunc(opts, func(opt IndustryReferenceSyncOptions) bool { return opt.Force })
		if meta.hash != "" && !force {
			count, skip, err := matchingReferenceSyncRun(ctx, tx, dataset, meta)
			if err != nil {
				return err
			}
			if skip {
				result = IndustryReferenceSyncResult{Unchanged: count, Skipped: true}
				return nil
			}
		}
		// 权威目录同步期间允许普通查询。写锁保护来源校验与差异计算，也避免逐行锁定未变更数据。
		if dataset.key != DatasetShippingAgents {
			if _, err := tx.ExecContext(ctx, "LOCK TABLE "+dataset.table+" IN SHARE ROW EXCLUSIVE MODE"); err != nil {
				return fmt.Errorf("锁定目录 %s 失败: %w", dataset.key, err)
			}
		}
		var err error
		result, err = apply(tx)
		if err != nil || meta.hash == "" {
			return err
		}
		return writeReferenceSyncRun(ctx, tx, dataset, meta, result.Created+result.Unchanged)
	})
	if err != nil {
		return IndustryReferenceSyncResult{}, err
	}
	return result, nil
}

func matchingReferenceSyncRun(ctx context.Context, tx *ent.Tx, dataset referenceDataset, meta referenceSyncMeta) (int, bool, error) {
	query := fmt.Sprintf(`
		SELECT run.record_count, (SELECT count(*) FROM %s WHERE %s AND source = run.source)
		FROM industry_reference_sync_runs AS run
		WHERE run.dataset_key = $1 AND run.source = $2 AND run.source_hash = $3`, dataset.table, dataset.scope)
	rows, err := tx.QueryContext(ctx, query, dataset.key, meta.source, meta.hash)
	if err != nil {
		return 0, false, referenceSyncRunsError("读取同步元数据", err)
	}
	defer rows.Close()
	if !rows.Next() {
		if err := rows.Err(); err != nil {
			return 0, false, referenceSyncRunsError("读取同步元数据", err)
		}
		return 0, false, nil
	}
	var recorded, current int
	if err := rows.Scan(&recorded, &current); err != nil {
		return 0, false, fmt.Errorf("解析同步元数据失败: %w", err)
	}
	if dataset.key == DatasetShippingAgents {
		return recorded, recorded > 0 && current >= recorded, nil
	}
	return recorded, current == recorded, nil
}

func writeReferenceSyncRun(ctx context.Context, tx *ent.Tx, dataset referenceDataset, meta referenceSyncMeta, agentSnapshotCount int) error {
	// 目录保留停用行，所以记录同步后的同源总数。船代只补缺，记录本次快照覆盖的代码数。
	count := "$5::int"
	args := []any{dataset.key, meta.source, meta.version, meta.hash, agentSnapshotCount}
	if dataset.key != DatasetShippingAgents {
		count = fmt.Sprintf("(SELECT count(*) FROM %s WHERE source = $2)", dataset.table)
		args = args[:4]
	}
	query := `
		INSERT INTO industry_reference_sync_runs (dataset_key, source, source_version, source_hash, record_count, synced_at)
		VALUES ($1, $2::text, $3, $4, ` + count + `, statement_timestamp())
		ON CONFLICT (dataset_key) DO UPDATE SET source = EXCLUDED.source, source_version = EXCLUDED.source_version,
			source_hash = EXCLUDED.source_hash, record_count = EXCLUDED.record_count, synced_at = EXCLUDED.synced_at`
	if _, err := tx.ExecContext(ctx, query, args...); err != nil {
		return referenceSyncRunsError("记录同步元数据", err)
	}
	return nil
}

func referenceSyncRunsError(operation string, err error) error {
	var state interface{ SQLState() string }
	if errors.As(err, &state) && state.SQLState() == "42P01" {
		return fmt.Errorf("%s失败，请先执行行业参考主数据同步元数据迁移: %w", operation, err)
	}
	return fmt.Errorf("%s失败: %w", operation, err)
}
