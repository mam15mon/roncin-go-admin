package service

import (
	"context"
	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/shopspring/decimal"
)

type exchangeRateStub struct {
	biz.ExchangeRateRepo
	context *biz.ExchangeRateContext
	rate    decimal.Decimal
}

func (s *exchangeRateStub) ResolveContext(context.Context, uuid.UUID) (*biz.ExchangeRateContext, error) {
	return s.context, nil
}

func (s *exchangeRateStub) ResolveRate(context.Context, uuid.UUID, biz.OrderFeeDirection, string, string, string) (biz.ResolvedRate, error) {
	return biz.ResolvedRate{Rate: s.rate, Source: biz.ExchangeRateSourceSystem}, nil
}
