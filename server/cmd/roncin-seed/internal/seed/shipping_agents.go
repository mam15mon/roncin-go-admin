package seed

import (
	"encoding/json"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/roncin/roncin-go-admin/server/internal/data"
)

const shippingAgentSnapshotFile = "shipping-agents.hgj.20261027.json"

func parseShippingAgentSnapshot(raw []byte) ([]data.ShippingAgentSyncRecord, error) {
	var snapshot struct {
		Success bool                           `json:"success"`
		Code    int                            `json:"code"`
		Data    []data.ShippingAgentSyncRecord `json:"data"`
	}
	if err := json.Unmarshal(raw, &snapshot); err != nil {
		return nil, fmt.Errorf("解析船代快照失败: %w", err)
	}
	if !snapshot.Success || snapshot.Code != 0 || len(snapshot.Data) != 29 {
		return nil, fmt.Errorf("船代快照须为成功响应且正好包含已核对的 29 条记录")
	}
	seen := make(map[int64]bool, len(snapshot.Data))
	for _, row := range snapshot.Data {
		if row.SourceID <= 0 || seen[row.SourceID] || row.Name == "" || strings.TrimSpace(row.Name) != row.Name || utf8.RuneCountInString(row.Name) > 200 || utf8.RuneCountInString(row.NameEN) > 200 || strings.TrimSpace(row.NameEN) != row.NameEN || row.SortOrder < 0 {
			return nil, fmt.Errorf("船代快照含非法字段或重复来源 ID：%d", row.SourceID)
		}
		seen[row.SourceID] = true
	}
	return snapshot.Data, nil
}
