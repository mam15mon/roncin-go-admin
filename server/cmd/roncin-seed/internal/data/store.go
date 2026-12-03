package data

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

// ReadStatus 在同一个只读快照中补查存储接口未返回的上次记录条数，避免同步并发提交导致误报。
func (s *Store) ReadStatus(ctx context.Context) ([]DatasetStatus, error) {
	var result []DatasetStatus
	err := s.data.WithinTransaction(ctx, func(txCtx context.Context) error {
		return s.data.WithTx(txCtx, func(tx *ent.Tx) error {
			if _, err := tx.ExecContext(txCtx, "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"); err != nil {
				return fmt.Errorf("建立同步状态只读快照失败: %w", err)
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
