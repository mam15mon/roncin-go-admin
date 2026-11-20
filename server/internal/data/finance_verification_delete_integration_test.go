package data

import (
	"context"
	"testing"

	verification "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeverification"
	allocation "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeverificationallocation"
	"github.com/shopspring/decimal"
)

func TestVerificationDeleteLatestSettlementPostgres(t *testing.T) {
	data, cleanup := getIntegrationData(t)
	t.Cleanup(cleanup)
	f := newVerificationPostgresFixture(t, data)
	ctx := context.Background()
	uc := f.newUsecase(NewVerificationRepo(data), NewExchangeRateRepo(data))
	first, err := uc.Create(ctx, f.organizationID, f.actorID, f.input("first"))
	if err != nil {
		t.Fatal(err)
	}
	second, err := uc.Create(ctx, f.organizationID, f.actorID, f.input("second"))
	if err != nil {
		t.Fatal(err)
	}
	if err := uc.Delete(ctx, f.organizationID, f.actorID, first.ID, first.Version); err == nil {
		t.Fatal("存在更晚结算时不能删除")
	}
	before, err := NewVerificationRepo(data).Get(ctx, f.organizationID, first.ID)
	if err != nil || before.CanDelete {
		t.Fatalf("最早核销应置灰: %+v %v", before, err)
	}
	if err := uc.Delete(ctx, f.organizationID, f.actorID, second.ID, second.Version+1); err == nil {
		t.Fatal("旧版本应拒绝且保留记录")
	}
	if err := uc.Delete(ctx, f.organizationID, f.actorID, second.ID, second.Version); err != nil {
		t.Fatal(err)
	}
	if exists := data.db.FinanceVerification.Query().Where(verification.IDEQ(second.ID)).ExistX(ctx); exists {
		t.Fatal("核销头未删除")
	}
	if exists := data.db.FinanceVerificationAllocation.Query().Where(allocation.VerificationIDEQ(second.ID)).ExistX(ctx); exists {
		t.Fatal("分摊未删除")
	}
	flow, err := NewFinanceCashflowRepo(data).Get(ctx, f.organizationID, f.cashflowID)
	if err != nil || !flow.UnverifiedAmount.Equal(decimal.NewFromInt(60)) {
		t.Fatalf("删除后应释放40且保留流水: %+v %v", flow, err)
	}
	if err := uc.Delete(ctx, f.organizationID, f.actorID, first.ID, first.Version); err != nil {
		t.Fatal(err)
	}
	remaining, err := NewFinanceCashflowRepo(data).Get(ctx, f.organizationID, f.cashflowID)
	if err != nil || !remaining.UnverifiedAmount.Equal(decimal.NewFromInt(100)) {
		t.Fatalf("全部删除后资金应全额可用: %+v %v", remaining, err)
	}
}
