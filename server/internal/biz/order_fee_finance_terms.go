package biz

import (
	"context"

	"github.com/go-kratos/kratos/v3/errors"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

var ErrOrderFeeFinanceRateInconsistent = errors.Conflict(
	"ORDER_FEE_FINANCE_RATE_INCONSISTENT", "同一订单内同方向、同币种的费用汇率必须一致，请一并提交需要调整的费用",
)

type OrderFeeFinanceTermsAdjustment struct {
	OrderFeeBulkTarget
	ExchangeRateOverride  *decimal.Decimal
	UseSystemExchangeRate bool
	TaxRate               *decimal.Decimal
}

func (a OrderFeeFinanceTermsAdjustment) ChangesExchangeRate() bool {
	return a.ExchangeRateOverride != nil || a.UseSystemExchangeRate
}

type OrderFeeFinanceTermsResult struct {
	Fees              []*OrderFee
	FeeContentVersion uint64
}

// PrepareOrderFeeFinanceTerms 在仓储锁内，以当前费用和同票完整报价快照计算新金额与审计。
type PrepareOrderFeeFinanceTerms func(context.Context, map[uuid.UUID]*OrderFee, []*OrderFee) (map[uuid.UUID]*AuditEvent, error)

func (uc *OrderFeeUsecase) AdjustFinanceTerms(ctx context.Context, p *Principal, orderID uuid.UUID, rows []OrderFeeFinanceTermsAdjustment) (*OrderFeeFinanceTermsResult, error) {
	if !p.CanOperateBusiness() || p.UserID == uuid.Nil {
		return nil, ErrOperatingCompanyRequired
	}
	if orderID == uuid.Nil || len(rows) > MaxOrderFeeSaveRows {
		return nil, ErrOrderFeeInvalidArgument
	}
	targets := make([]OrderFeeBulkTarget, 0, len(rows))
	for _, row := range rows {
		targets = append(targets, row.OrderFeeBulkTarget)
	}
	if err := validateOrderFeeBulkTargets(targets); err != nil {
		return nil, err
	}
	org := p.Organization.ID
	return uc.repo.AdjustFinanceTerms(ctx, p, orderID, rows, func(txCtx context.Context, fees map[uuid.UUID]*OrderFee, current []*OrderFee) (map[uuid.UUID]*AuditEvent, error) {
		audits := make(map[uuid.UUID]*AuditEvent, len(rows))
		rates := make(map[orderFeeRateGroup]decimal.Decimal)
		for _, row := range rows {
			fee := fees[row.FeeID]
			before := *fee
			if err := uc.applyFinanceTerms(txCtx, org, orderID, fee, row, current); err != nil {
				return nil, err
			}
			if row.ChangesExchangeRate() {
				rates[orderFeeRateGroup{fee.Direction, fee.Currency}] = fee.ExchangeRate
			}
			fee.Version++
			audits[fee.ID] = orderFeeFinanceTermsAudit(org, p.UserID, orderID, &before, fee, row)
		}
		for _, fee := range current {
			if updated, ok := fees[fee.ID]; ok {
				fee = updated
			}
			if rate, ok := rates[orderFeeRateGroup{fee.Direction, fee.Currency}]; ok && !rate.Equal(fee.ExchangeRate) {
				return nil, ErrOrderFeeFinanceRateInconsistent
			}
		}
		return audits, nil
	})
}

type orderFeeRateGroup struct {
	direction OrderFeeDirection
	currency  string
}

func (uc *OrderFeeUsecase) applyFinanceTerms(ctx context.Context, org, orderID uuid.UUID, fee *OrderFee, row OrderFeeFinanceTermsAdjustment, current []*OrderFee) error {
	if (!row.ChangesExchangeRate() && row.TaxRate == nil) ||
		(row.ExchangeRateOverride != nil && (row.UseSystemExchangeRate || !validExchangeRate(*row.ExchangeRateOverride))) ||
		(row.TaxRate != nil && !validOrderFeeTaxRate(*row.TaxRate)) {
		return ErrOrderFeeInvalidArgument
	}
	if row.ChangesExchangeRate() {
		fee.ExchangeRateOverride = row.ExchangeRateOverride
		if err := uc.resolveExchangeRate(ctx, org, orderID, fee, true, current); err != nil {
			return err
		}
	}
	if row.TaxRate != nil {
		fee.TaxRate = row.TaxRate
		// 数量乘单价是含税/未税输入基数，已存总额可能已含本次调整前的税。
		fee.TotalAmount = fee.Quantity.Mul(fee.UnitPrice)
		return calculateOrderFeeAmounts(fee)
	}
	return calculateOrderFeeBaseAmount(fee)
}

func orderFeeFinanceTermsAudit(org, actor, orderID uuid.UUID, before, after *OrderFee, row OrderFeeFinanceTermsAdjustment) *AuditEvent {
	audit := orderFeeAudit(org, actor, orderID, after.ID, "order.fee.adjust_finance_terms", after)
	audit.ResourceType = "ORDER_FEE"
	audit.ResourceID = after.ID.String()
	if row.ChangesExchangeRate() {
		audit.Details["fee.exchange_rate_before"] = before.ExchangeRate.StringFixed(8)
		audit.Details["fee.exchange_rate_after"] = after.ExchangeRate.StringFixed(8)
		audit.Details["fee.exchange_rate_source_before"] = before.ExchangeRateSource
		audit.Details["fee.exchange_rate_source_after"] = after.ExchangeRateSource
		audit.Details["fee.exchange_rate_date_before"] = before.ExchangeRateDate
		audit.Details["fee.exchange_rate_date_after"] = after.ExchangeRateDate
		if before.ExchangeRateSettingID != nil {
			audit.Details["fee.exchange_rate_setting_id_before"] = before.ExchangeRateSettingID.String()
		}
		if after.ExchangeRateSettingID != nil {
			audit.Details["fee.exchange_rate_setting_id_after"] = after.ExchangeRateSettingID.String()
		}
	}
	if row.TaxRate != nil {
		audit.Details["fee.tax_rate_before"] = decimalPointerAuditText(before.TaxRate)
		audit.Details["fee.tax_rate_after"] = decimalPointerAuditText(after.TaxRate)
	}
	return audit
}
