package data

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
)

func deleteAfterFirstSettlementRead(t *testing.T, remove func() error) ent.Interceptor {
	t.Helper()
	removed := false
	return ent.InterceptFunc(func(next ent.Querier) ent.Querier {
		return ent.QuerierFunc(func(ctx context.Context, query ent.Query) (ent.Value, error) {
			value, err := next.Query(ctx, query)
			if current, ok := transactionFromContext(ctx); !ok || !current.readSnapshot {
				t.Fatal("结算列表查询必须共享只读快照")
			}
			if err == nil && !removed {
				removed = true
				err = remove()
			}
			return value, err
		})
	})
}

func TestVerificationListReadSnapshotPostgres(t *testing.T) {
	d, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	ctx := context.Background()
	f := newReportFixture(t, d)
	bill := f.bill(nil, "100")
	early, _ := f.verification(bill, "20")
	late, allocation := f.verification(bill, "30")
	d.db.FinanceVerification.Intercept(deleteAfterFirstSettlementRead(t, func() error {
		return d.WithinTransaction(ctx, func(txCtx context.Context) error {
			client, err := d.client(txCtx)
			if err != nil {
				return err
			}
			if err := client.FinanceVerificationAllocation.DeleteOneID(allocation.ID).Exec(txCtx); err != nil {
				return err
			}
			return client.FinanceVerification.DeleteOneID(late.ID).Exec(txCtx)
		})
	}))
	repo := NewVerificationRepo(d)
	filter := biz.VerificationFilter{Page: 1, PageSize: 20}
	first, err := repo.List(ctx, f.org, filter)
	if err != nil || first.Total != 2 || first.MatchedSummary.Count != 2 || len(first.Items) != 2 ||
		len(first.Summary.AmountsByBaseCurrency) != 1 || !first.Summary.AmountsByBaseCurrency[0].ReceivableBaseAmount.Equal(decimal.NewFromInt(50)) ||
		first.Items[1].ID != early.ID || first.Items[1].CanDelete {
		t.Fatalf("核销列表应完整读取删除前快照: %+v %v", first, err)
	}
	after, err := repo.List(ctx, f.org, filter)
	if err != nil || after.Total != 1 || after.MatchedSummary.Count != 1 || len(after.Items) != 1 ||
		!after.Summary.AmountsByBaseCurrency[0].ReceivableBaseAmount.Equal(decimal.NewFromInt(20)) ||
		after.Items[0].ID != early.ID || !after.Items[0].CanDelete {
		t.Fatalf("核销列表下一次读取应完整采纳删除: %+v %v", after, err)
	}
}

func TestNettingListReadSnapshotPostgres(t *testing.T) {
	d, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	ctx := context.Background()
	f := newReportFixture(t, d)
	bill := f.bill(nil, "100")
	early, _ := f.netting(bill, "20")
	late, allocation := f.netting(bill, "30")
	d.db.FinanceNetting.Intercept(deleteAfterFirstSettlementRead(t, func() error {
		return d.WithinTransaction(ctx, func(txCtx context.Context) error {
			client, err := d.client(txCtx)
			if err != nil {
				return err
			}
			if err := client.FinanceNettingAllocation.DeleteOneID(allocation.ID).Exec(txCtx); err != nil {
				return err
			}
			return client.FinanceNetting.DeleteOneID(late.ID).Exec(txCtx)
		})
	}))
	repo := NewFinanceNettingRepo(d)
	filter := biz.FinanceNettingFilter{Page: 1, PageSize: 20}
	scope := []uuid.UUID{f.org}
	first, err := repo.List(ctx, scope, filter)
	if err != nil || first.Total != 2 || first.MatchedSummary.Count != 2 || len(first.Items) != 2 ||
		len(first.Summary.AmountsByBaseCurrency) != 1 || !first.Summary.AmountsByBaseCurrency[0].NettingBaseAmount.Equal(decimal.NewFromInt(50)) ||
		first.Items[1].ID != early.ID || first.Items[1].CanDelete {
		t.Fatalf("对冲列表应完整读取删除前快照: %+v %v", first, err)
	}
	after, err := repo.List(ctx, scope, filter)
	if err != nil || after.Total != 1 || after.MatchedSummary.Count != 1 || len(after.Items) != 1 ||
		!after.Summary.AmountsByBaseCurrency[0].NettingBaseAmount.Equal(decimal.NewFromInt(20)) ||
		after.Items[0].ID != early.ID || !after.Items[0].CanDelete {
		t.Fatalf("对冲列表下一次读取应完整采纳删除: %+v %v", after, err)
	}
}
