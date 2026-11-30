package service

import (
	"context"

	"github.com/google/uuid"
	v1 "github.com/roncin/roncin-go-admin/server/api/order/v1"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
)

func (s *OrderFeeService) AdjustOrderFeeFinanceTerms(ctx context.Context, req *v1.AdjustOrderFeeFinanceTermsRequest) (*v1.AdjustOrderFeeFinanceTermsResponse, error) {
	p, err := biz.RequirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	orderID, err := uuid.Parse(req.GetOrderId())
	if err != nil || len(req.GetRows()) > biz.MaxOrderFeeSaveRows || len(req.ProtoReflect().GetUnknown()) != 0 {
		return nil, biz.ErrOrderFeeInvalidArgument
	}
	rows := make([]biz.OrderFeeFinanceTermsAdjustment, 0, len(req.GetRows()))
	for _, item := range req.GetRows() {
		feeID, err := uuid.Parse(item.GetFeeId())
		if err != nil || len(item.ProtoReflect().GetUnknown()) != 0 {
			return nil, biz.ErrOrderFeeInvalidArgument
		}
		row := biz.OrderFeeFinanceTermsAdjustment{
			OrderFeeBulkTarget:    biz.OrderFeeBulkTarget{FeeID: feeID, ExpectedVersion: item.GetExpectedVersion()},
			UseSystemExchangeRate: item.GetUseSystemExchangeRate(),
		}
		if item.ExchangeRateOverride != nil {
			rate, err := parsePlainDecimal(*item.ExchangeRateOverride)
			if err != nil {
				return nil, biz.ErrOrderFeeInvalidArgument
			}
			row.ExchangeRateOverride = &rate
		}
		if item.TaxRate != nil {
			rate, err := parsePlainDecimal(*item.TaxRate)
			if err != nil {
				return nil, biz.ErrOrderFeeInvalidArgument
			}
			row.TaxRate = &rate
		}
		rows = append(rows, row)
	}
	result, err := s.usecase.AdjustFinanceTerms(ctx, p, orderID, rows)
	if err != nil {
		return nil, err
	}
	data := make([]*v1.OrderFee, 0, len(result.Fees))
	for _, fee := range result.Fees {
		data = append(data, orderFeeToAPI(fee))
	}
	return ok(ctx, &v1.AdjustOrderFeeFinanceTermsResponse{Data: data, FeeContentVersion: result.FeeContentVersion}), nil
}
