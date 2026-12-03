package seeddata

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"strings"

	"github.com/roncin/roncin-go-admin/server/internal/conf"
	storage "github.com/roncin/roncin-go-admin/server/internal/data"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
)

type Store struct {
	*storage.IndustryReferenceSyncStore
	data *storage.Data
}

func OpenStore() (*Store, func(), error) {
	databaseSource := strings.TrimSpace(os.Getenv("DATABASE_SOURCE"))
	if databaseSource == "" {
		return nil, nil, errors.New("DATABASE_SOURCE 不能为空")
	}
	db, cleanup, err := storage.NewData(&conf.Data{Database: &conf.Data_Database{Driver: "postgres", Source: databaseSource}}, slog.Default())
	if err != nil {
		return nil, nil, err
	}
	return &Store{IndustryReferenceSyncStore: storage.NewIndustryReferenceSyncStore(db), data: db}, cleanup, nil
}

type DatasetStatus struct {
	storage.IndustryReferenceDatasetStatus
	RecordedCount int
}

// ReadStatus 在同一个只读快照中检查同步记录表并读取状态。尚无记录表时返回 nil。
func (s *Store) ReadStatus(ctx context.Context) ([]DatasetStatus, error) {
	var result []DatasetStatus
	err := s.data.WithinTransaction(ctx, func(txCtx context.Context) error {
		return s.data.WithTx(txCtx, func(tx *ent.Tx) error {
			if _, err := tx.ExecContext(txCtx, "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"); err != nil {
				return fmt.Errorf("建立同步状态只读快照失败: %w", err)
			}
			exists, err := syncTableExists(txCtx, tx)
			if err != nil || !exists {
				return err
			}
			statuses, err := s.GetIndustryReferenceStatus(txCtx)
			if err != nil {
				return err
			}
			counts, err := readRecordedCounts(txCtx, tx)
			if err != nil {
				return fmt.Errorf("读取上次同步条数失败: %w", err)
			}
			for _, status := range statuses {
				result = append(result, DatasetStatus{status, counts[status.DatasetKey]})
			}
			return nil
		})
	})
	return result, err
}

func syncTableExists(ctx context.Context, tx *ent.Tx) (bool, error) {
	rows, err := tx.QueryContext(ctx, "SELECT to_regclass(quote_ident(current_schema()) || '.industry_reference_sync_runs') IS NOT NULL")
	if err != nil {
		return false, fmt.Errorf("检查行业主数据同步记录表: %w", err)
	}
	defer rows.Close()
	var exists bool
	if rows.Next() {
		if err := rows.Scan(&exists); err != nil {
			return false, fmt.Errorf("读取行业主数据同步记录表检查结果: %w", err)
		}
	}
	return exists, rows.Err()
}

func readRecordedCounts(ctx context.Context, tx *ent.Tx) (map[string]int, error) {
	rows, err := tx.QueryContext(ctx, "SELECT dataset_key, record_count FROM industry_reference_sync_runs")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	counts := make(map[string]int)
	for rows.Next() {
		var key string
		var count int
		if err := rows.Scan(&key, &count); err != nil {
			return nil, err
		}
		counts[key] = count
	}
	return counts, rows.Err()
}
