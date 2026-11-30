package service

import (
	"context"
	"testing"

	"github.com/google/uuid"
	v1 "github.com/roncin/roncin-go-admin/server/api/order/v1"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/shopspring/decimal"
)

type feeRateProjectionRepo struct{ biz.OrderFeeRepo }

func (*feeRateProjectionRepo) Options(context.Context, uuid.UUID, uuid.UUID) (*biz.OrderFeeOptions, error) {
	return &biz.OrderFeeOptions{}, nil
}
func (*feeRateProjectionRepo) OrderRateDate(context.Context, uuid.UUID, uuid.UUID) (*biz.Order, error) {
	return &biz.Order{TradeDirection: biz.OrderTradeExport, ETD: "2026-11-30T00:00:00+08:00"}, nil
}

type feeRateProjectionExchangeRepo struct {
	biz.ExchangeRateRepo
	setting *uuid.UUID
}

func (*feeRateProjectionExchangeRepo) ResolveContext(_ context.Context, company uuid.UUID) (*biz.ExchangeRateContext, error) {
	return &biz.ExchangeRateContext{OwnerOrganizationID: company, BaseCurrency: "CNY"}, nil
}
func (r *feeRateProjectionExchangeRepo) ResolveRate(context.Context, uuid.UUID, biz.OrderFeeDirection, string, string, string) (biz.ResolvedRate, error) {
	return biz.ResolvedRate{Rate: decimal.RequireFromString("7.2"), Source: biz.ExchangeRateSourceWeekly, Date: "2026-11-30", SettingID: r.setting}, nil
}

func TestResolveFeeExchangeRateProjectsSettingID(t *testing.T) {
	company, setting := uuid.New(), uuid.New()
	for _, id := range []*uuid.UUID{&setting, nil} {
		uc := biz.NewOrderFeeUsecase(&feeRateProjectionRepo{}, biz.NewExchangeRateUsecase(&feeRateProjectionExchangeRepo{setting: id}, nil), nil, nil, nil)
		service := &OrderFeeService{usecase: uc}
		ctx := biz.WithPrincipal(context.Background(), &biz.Principal{UserID: uuid.New(), Organization: biz.Organization{ID: company}})
		result, err := service.ResolveFeeExchangeRate(ctx, &v1.ResolveFeeExchangeRateRequest{OrderId: uuid.NewString(), Direction: v1.OrderFeeDirection_ORDER_FEE_DIRECTION_RECEIVABLE, Currency: "USD"})
		if err != nil {
			t.Fatal(err)
		}
		if id == nil {
			if result.ExchangeRateSettingId != nil {
				t.Fatal("无设置命中应保持不存在")
			}
		} else if result.GetExchangeRateSettingId() != setting.String() {
			t.Fatalf("周汇率设置 ID 丢失: %+v", result)
		}
	}
	uc := biz.NewOrderFeeUsecase(&feeRateProjectionRepo{}, biz.NewExchangeRateUsecase(&feeRateProjectionExchangeRepo{setting: &setting}, nil), nil, nil, nil)
	service := &OrderFeeService{usecase: uc}
	ctx := biz.WithPrincipal(context.Background(), &biz.Principal{UserID: uuid.New(), Organization: biz.Organization{ID: company}})
	result, err := service.ResolveFeeExchangeRate(ctx, &v1.ResolveFeeExchangeRateRequest{OrderId: uuid.NewString(), Direction: v1.OrderFeeDirection_ORDER_FEE_DIRECTION_RECEIVABLE, Currency: "CNY"})
	if err != nil || result.GetExchangeRate() != "1.00000000" || result.ExchangeRateSettingId != nil {
		t.Fatalf("本位币恒等汇率不得引用周设置: %+v %v", result, err)
	}
}

func TestFeeLedgerProjectsHouseNo(t *testing.T) {
	for _, no := range []string{"HBL-20261130", "HAWB-20261130", ""} {
		result := feeLedgerItemToAPI(&biz.FeeLedgerItem{Fee: &biz.OrderFee{OrderHouseNo: no}})
		if result.GetHouseNo() != no || (no == "" && result.HouseNo != nil) {
			t.Fatalf("分单号投影错误: %+v", result)
		}
	}
}
