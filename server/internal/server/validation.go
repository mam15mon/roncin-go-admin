package server

import (
	"errors"

	"github.com/go-kratos/kratos/v3/middleware"
	"github.com/go-kratos/kratos/v3/middleware/validate"
	orderv1 "github.com/roncin/roncin-go-admin/server/api/order/v1"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"go.einride.tech/aip/fieldbehavior"
	"google.golang.org/protobuf/proto"
)

// RequiredFieldsValidator 统一校验 HTTP 与 gRPC 请求中的 Proto 必填字段。
func RequiredFieldsValidator() middleware.Middleware {
	return validate.Validator(func(request any) error {
		if order, ok := request.(*orderv1.CreateOrderRequest); ok && order.GetTradeDirection() == orderv1.TradeDirection_TRADE_DIRECTION_UNSPECIFIED {
			return errors.New(biz.ErrOrderTradeDirectionInvalid.Message)
		}
		message, ok := request.(proto.Message)
		if !ok {
			return nil
		}
		return fieldbehavior.ValidateRequiredFields(message)
	})
}
