package service

import (
	"strings"
	"testing"

	"github.com/go-kratos/kratos/v3/errors"
	"github.com/google/uuid"
	financev1 "github.com/roncin/roncin-go-admin/server/api/finance/v1"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
)

func TestSyncExchangeRatesRejectsInvalidBaselineInRequest(t *testing.T) {
	ctx := biz.WithPrincipal(t.Context(), &biz.Principal{UserID: uuid.New(), Organization: biz.Organization{ID: uuid.New()}})
	service := NewExchangeRateService(nil)
	for _, rate := range []string{"0", "-1", "7.12345", "7.12340"} {
		t.Run(rate, func(t *testing.T) {
			_, err := service.SyncExchangeRates(ctx, &financev1.SyncExchangeRatesRequest{
				Target: financev1.ExchangeRateSyncTarget_EXCHANGE_RATE_SYNC_TARGET_CURRENT_WEEK, TargetWeekStart: "2026-09-14",
				Rows: []*financev1.SyncExchangeRateRow{
					{FromCurrency: "USD", ArRate: "6.7", ApRate: "6.8"},
					{FromCurrency: "EUR", ArRate: "7.1", ApRate: "7.2", Rate: rate},
				},
			})
			got := errors.FromError(err)
			if got == nil || got.Reason != biz.ErrExchangeRateSyncRowsInvalid.Reason ||
				got.Metadata["row"] != "2" || got.Metadata["field"] != "rate" ||
				!strings.Contains(got.Message, "第 2 行：基准汇率") {
				t.Fatalf("应报告请求中基准汇率所在行和字段，实际错误 %v", err)
			}
		})
	}
}
