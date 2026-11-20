package data

import (
	"context"
	"errors"

	entsql "entgo.io/ent/dialect/sql"
	"github.com/google/uuid"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	commission "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecommission"
	adjustment "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecommissionadjustment"
	commissionline "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecommissionline"
	supplementent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfeesupplementrequest"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/predicate"
)

func commissionListPredicatesScoped(organizationIDs []uuid.UUID, f biz.CommissionFilter) []predicate.FinanceCommission {
	p := []predicate.FinanceCommission{commission.OrganizationIDIn(organizationIDs...)}
	if f.Keyword != "" {
		p = append(p, commission.Or(commission.CommissionNoContainsFold(f.Keyword), commission.EmployeeNameContainsFold(f.Keyword), commission.RuleNameContainsFold(f.Keyword), commission.SearchKeywordsContainsFold(f.Keyword)))
	}
	if f.Status != "" {
		p = append(p, commission.StatusEQ(commission.Status(f.Status)))
	}
	if f.CommissionDateFrom != "" {
		p = append(p, commission.CommissionDateGTE(f.CommissionDateFrom))
	}
	if f.CommissionDateTo != "" {
		p = append(p, commission.CommissionDateLTE(f.CommissionDateTo))
	}
	return p
}

func (r *commissionRepo) List(ctx context.Context, org uuid.UUID, f biz.CommissionFilter) (*biz.CommissionListResult, error) {
	return r.ListScoped(ctx, []uuid.UUID{org}, f)
}
func (r *commissionRepo) ListScoped(ctx context.Context, organizationIDs []uuid.UUID, f biz.CommissionFilter) (*biz.CommissionListResult, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	q := client.FinanceCommission.Query().Where(commissionListPredicatesScoped(organizationIDs, f)...)
	matchedSummary, err := loadCommissionMatchedSummary(ctx, q.Clone())
	if err != nil {
		return nil, err
	}
	total := matchedSummary.Count
	xs, err := q.WithOrganization().WithAdjustments(func(q *ent.FinanceCommissionAdjustmentQuery) {
		q.WithOrganization().Order(adjustment.ByCreatedAt())
	}).Order(commission.ByCommissionDate(entsql.OrderDesc()), commission.ByCreatedAt(entsql.OrderDesc()), commission.ByID(entsql.OrderDesc())).Offset((f.Page - 1) * f.PageSize).Limit(f.PageSize).All(ctx)
	if err != nil {
		return nil, err
	}
	result := &biz.CommissionListResult{Items: make([]*biz.FinanceCommission, 0, len(xs)), Total: total, MatchedSummary: matchedSummary}
	for _, x := range xs {
		item, err := commissionWithLinesToBiz(x)
		if err != nil {
			return nil, err
		}
		result.Items = append(result.Items, item)
	}
	return result, nil
}

// commissionCNYCurrency 是提成 CNY 折算快照的固定币种。
const commissionCNYCurrency = "CNY"

type commissionMatchedRow struct {
	Status       string `json:"status"`
	BaseCurrency string `json:"base_currency"`
	RecordCount  int64  `json:"record_count"`
	Amount       string `json:"amount"`
	CNYAmount    string `json:"cny_amount"`
}

// loadCommissionMatchedSummary 在分页前按状态与本币聚合有效提成。有效金额口径与
// commissionWithLinesToBiz 一致：原始提成 + 已确认/已发放调整（冲减取负），CNY 调整
// 按主单汇率快照逐单折算并保留 8 位小数后再求和。
func loadCommissionMatchedSummary(ctx context.Context, q *ent.FinanceCommissionQuery) (biz.FinanceLedgerMatchedSummary, error) {
	adjustmentSum := func(s *entsql.Selector) string {
		return "COALESCE((SELECT SUM(CASE WHEN a." + adjustment.FieldDirection + " = '" + string(adjustment.DirectionDECREASE) + "' THEN -a." + adjustment.FieldAmount + " ELSE a." + adjustment.FieldAmount + " END) FROM " + adjustment.Table + " a WHERE a." + adjustment.FieldCommissionID + " = " + s.C(commission.FieldID) + " AND a." + adjustment.FieldStatus + " IN ('" + string(adjustment.StatusCONFIRMED) + "', '" + string(adjustment.StatusPAID) + "')), 0)"
	}
	rows := make([]commissionMatchedRow, 0)
	if err := q.GroupBy(commission.FieldStatus, commission.FieldBaseCurrency).Aggregate(
		ent.As(ent.Count(), "record_count"),
		func(s *entsql.Selector) string {
			return entsql.As("SUM("+s.C(commission.FieldCommissionAmount)+" + "+adjustmentSum(s)+")", "amount")
		},
		func(s *entsql.Selector) string {
			return entsql.As("SUM("+s.C(commission.FieldCnyCommissionAmount)+" + ROUND("+adjustmentSum(s)+" * "+s.C(commission.FieldCnyExchangeRate)+", 8))", "cny_amount")
		},
	).Scan(ctx, &rows); err != nil {
		return biz.FinanceLedgerMatchedSummary{}, err
	}
	matched := make([]financeLedgerMatchedRow, 0, len(rows))
	for _, row := range rows {
		cnyCurrency, cnyAmount := commissionCNYCurrency, row.CNYAmount
		matched = append(matched, financeLedgerMatchedRow{Direction: row.Status, Currency: row.BaseCurrency, BaseCurrency: &cnyCurrency, Amount: row.Amount, BaseAmount: &cnyAmount, RecordCount: row.RecordCount})
	}
	return financeLedgerMatchedSummaryFromRows(matched)
}

// Count 按列表同一谓词统计提成总数，供导出上限门禁使用。
func (r *commissionRepo) Count(ctx context.Context, org uuid.UUID, f biz.CommissionFilter) (int64, error) {
	return r.CountScoped(ctx, []uuid.UUID{org}, f)
}

func (r *commissionRepo) CountScoped(ctx context.Context, organizationIDs []uuid.UUID, f biz.CommissionFilter) (int64, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return 0, err
	}
	total, err := client.FinanceCommission.Query().Where(commissionListPredicatesScoped(organizationIDs, f)...).Count(ctx)
	if err != nil {
		return 0, err
	}
	return int64(total), nil
}

// ExportBatch 按列表同谓词与稳定排序（commission_date DESC, created_at DESC,
// id DESC）分页读取一批提成；调整单随行加载，保证 CNY 调整与有效金额的
// 动态口径与列表一致。
func (r *commissionRepo) ExportBatch(ctx context.Context, org uuid.UUID, f biz.CommissionFilter) ([]*biz.FinanceCommission, error) {
	return r.ExportBatchScoped(ctx, []uuid.UUID{org}, f)
}

func (r *commissionRepo) ExportBatchScoped(ctx context.Context, organizationIDs []uuid.UUID, f biz.CommissionFilter) ([]*biz.FinanceCommission, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	xs, err := client.FinanceCommission.Query().Where(commissionListPredicatesScoped(organizationIDs, f)...).WithOrganization().WithAdjustments(func(q *ent.FinanceCommissionAdjustmentQuery) {
		q.WithOrganization().Order(adjustment.ByCreatedAt())
	}).Order(commission.ByCommissionDate(entsql.OrderDesc()), commission.ByCreatedAt(entsql.OrderDesc()), commission.ByID(entsql.OrderDesc())).Offset((f.Page - 1) * f.PageSize).Limit(f.PageSize).All(ctx)
	if err != nil {
		return nil, err
	}
	items := make([]*biz.FinanceCommission, 0, len(xs))
	for _, x := range xs {
		item, convertErr := commissionWithLinesToBiz(x)
		if convertErr != nil {
			return nil, convertErr
		}
		items = append(items, item)
	}
	return items, nil
}

var errCommissionExportAuditTransaction = errors.New("提成导出审计不支持共享事务上下文")

// SaveExportAudit 直接持久化只读导出的审计；显式拒绝共享事务上下文，避免审计随业务回滚。
func (r *commissionRepo) SaveExportAudit(ctx context.Context, event *biz.AuditEvent) error {
	if current, ok := transactionFromContext(ctx); ok {
		if !current.active.Load() {
			return errTransactionContextClosed
		}
		return errCommissionExportAuditTransaction
	}
	client, err := r.data.client(ctx)
	if err != nil {
		return err
	}
	return writeAudit(ctx, client.AuditLog, event)
}

func (r *commissionRepo) GetByKey(ctx context.Context, org uuid.UUID, key string) (*biz.FinanceCommission, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	x, err := client.FinanceCommission.Query().Where(commission.OrganizationIDEQ(org), commission.IdempotencyKeyEQ(key)).WithOrganization().WithLines(func(q *ent.FinanceCommissionLineQuery) {
		q.Order(commissionline.ByOrderNo(), commissionline.ByOrderID()).WithOrder(func(q *ent.OrderQuery) {
			q.WithFeeSupplementRequests(func(q *ent.OrderFeeSupplementRequestQuery) {
				q.Where(supplementent.StatusEQ(supplementent.StatusPENDING))
			})
		})
	}).WithAdjustments(func(q *ent.FinanceCommissionAdjustmentQuery) {
		q.WithOrganization().Order(adjustment.ByCreatedAt())
	}).Only(ctx)
	if ent.IsNotFound(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return commissionWithLinesToBiz(x)
}

func (r *commissionRepo) Get(ctx context.Context, org, id uuid.UUID) (*biz.FinanceCommission, error) {
	return r.GetScoped(ctx, []uuid.UUID{org}, id)
}
func (r *commissionRepo) GetScoped(ctx context.Context, organizationIDs []uuid.UUID, id uuid.UUID) (*biz.FinanceCommission, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	x, err := client.FinanceCommission.Query().Where(commission.IDEQ(id), commission.OrganizationIDIn(organizationIDs...)).WithOrganization().WithLines(func(q *ent.FinanceCommissionLineQuery) {
		q.Order(commissionline.ByOrderNo(), commissionline.ByOrderID()).WithOrder(func(q *ent.OrderQuery) {
			q.WithFeeSupplementRequests(func(q *ent.OrderFeeSupplementRequestQuery) {
				q.Where(supplementent.StatusEQ(supplementent.StatusPENDING))
			})
		})
	}).WithAdjustments(func(q *ent.FinanceCommissionAdjustmentQuery) {
		q.WithOrganization().Order(adjustment.ByCreatedAt())
	}).Only(ctx)
	if err != nil {
		return nil, mapEntError(err, biz.ErrCommissionNotFound, nil)
	}
	return commissionWithLinesToBiz(x)
}
