package data

import (
	"context"

	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/access"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	feeent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfee"
)

func (r *orderFeeRepo) AdjustFinanceTerms(ctx context.Context, p *biz.Principal, orderID uuid.UUID, rows []biz.OrderFeeFinanceTermsAdjustment, prepare biz.PrepareOrderFeeFinanceTerms) (*biz.OrderFeeFinanceTermsResult, error) {
	org := p.Organization.ID
	ids := make([]uuid.UUID, 0, len(rows))
	adjustments := make(map[uuid.UUID]biz.OrderFeeFinanceTermsAdjustment, len(rows))
	var changeRate, changeTax bool
	for _, row := range rows {
		ids = append(ids, row.FeeID)
		adjustments[row.FeeID] = row
		changeRate = changeRate || row.ChangesExchangeRate()
		changeTax = changeTax || row.TaxRate != nil
	}

	result := &biz.OrderFeeFinanceTermsResult{}
	err := r.data.WithinTransaction(ctx, func(txCtx context.Context) error {
		return r.data.WithTx(txCtx, func(tx *ent.Tx) error {
			client := tx.Client()
			if err := lockFeeAuthorizationParents(txCtx, client, p.UserID); err != nil {
				return err
			}
			order, err := lockOrdersForFeeEconomics(txCtx, tx, org, orderID)
			if err != nil {
				return err
			}
			if err := authorizeFeeFinanceTerms(txCtx, client, p.UserID, order, changeRate, changeTax); err != nil {
				return err
			}
			if order.LockedAt != nil {
				return biz.ErrOrderAlreadyLocked
			}
			if err := ensureOrderBusinessEditable(txCtx, tx, order); err != nil {
				return err
			}

			items, err := client.OrderFee.Query().Where(feeent.OrderIDEQ(orderID), feeent.IDIn(ids...)).
				WithSettlementParty().WithFinanceBillLines(effectiveBillLineFilter).Order(feeent.ByID()).ForUpdate().All(txCtx)
			if err != nil {
				return err
			}
			fees := make(map[uuid.UUID]*biz.OrderFee, len(items))
			for _, item := range items {
				fee, err := orderFeeToBiz(item)
				if err != nil {
					return err
				}
				fees[fee.ID] = fee
			}
			for _, row := range rows {
				fee := fees[row.FeeID]
				switch {
				case fee == nil:
					return biz.ErrOrderFeeNotFound
				case !biz.IsCurrentFee(fee):
					return biz.ErrFeeCorrectionProtected
				case fee.HasActiveBill:
					return biz.ErrOrderFeeBillOccupied
				case fee.Version != row.ExpectedVersion:
					return biz.ErrOrderFeeVersionConflict
				}
			}

			var current []*biz.OrderFee
			if changeRate {
				current, err = currentOrderFeeRates(txCtx, client, orderID)
				if err != nil {
					return err
				}
			}
			audits, err := prepare(txCtx, fees, current)
			if err != nil {
				return err
			}
			for _, item := range items {
				fee := fees[item.ID]
				if err := saveFeeFinanceTerms(txCtx, client, item, fee, adjustments[item.ID]); err != nil {
					return err
				}
				if err := writeAudit(txCtx, client.AuditLog, audits[fee.ID]); err != nil {
					return err
				}
			}
			updated, err := client.Order.UpdateOne(order).AddFeeContentVersion(1).Save(txCtx)
			if err != nil {
				return err
			}
			result.FeeContentVersion = updated.FeeContentVersion
			return nil
		})
	})
	if err != nil {
		return nil, err
	}

	fees, err := r.List(ctx, org, orderID)
	if err != nil {
		return nil, err
	}
	byID := make(map[uuid.UUID]*biz.OrderFee, len(fees))
	for _, fee := range fees {
		byID[fee.ID] = fee
	}
	for _, id := range ids {
		if fee := byID[id]; fee != nil {
			result.Fees = append(result.Fees, fee)
		}
	}
	return result, nil
}

func authorizeFeeFinanceTerms(ctx context.Context, client *ent.Client, userID uuid.UUID, order *ent.Order, changeRate, changeTax bool) error {
	allowed, err := hasRealtimeFeePermission(ctx, client, order.OrganizationID, userID, access.FinanceFeeRead, false)
	if err != nil {
		return err
	}
	if !allowed {
		key := access.OrderPermission(access.OrderBusinessType(order.BusinessType), access.OrderFeeRead)
		allowed, err = hasRealtimeFeePermission(ctx, client, order.OrganizationID, userID, key, false)
		if err != nil {
			return err
		}
		if !allowed {
			return biz.ErrFeeReviewForbidden
		}
	}
	for _, check := range []struct {
		required bool
		key      string
		denied   error
	}{
		{changeRate, access.FinanceOrderFeeExchangeRateOverride, biz.ErrOrderFeeExchangeRateOverrideForbidden},
		{changeTax, access.FinanceOrderFeeTaxRateEdit, biz.ErrOrderFeeTaxRateForbidden},
	} {
		if !check.required {
			continue
		}
		allowed, err := hasRealtimeFeePermission(ctx, client, order.OrganizationID, userID, check.key, false)
		if err != nil {
			return err
		}
		if !allowed {
			return check.denied
		}
	}
	return nil
}

// currentOrderFeeRates 在订单行锁内读取整票当前报价，包括已建账的冻结费用。
func currentOrderFeeRates(ctx context.Context, client *ent.Client, orderID uuid.UUID) ([]*biz.OrderFee, error) {
	items, err := client.OrderFee.Query().Where(feeent.OrderIDEQ(orderID), currentOrderFeePredicate()).
		Select(feeent.FieldID, feeent.FieldDirection, feeent.FieldCurrency, feeent.FieldExchangeRate).All(ctx)
	if err != nil {
		return nil, err
	}
	fees := make([]*biz.OrderFee, 0, len(items))
	for _, item := range items {
		rate, err := decimalOf(item.ExchangeRate)
		if err != nil {
			return nil, err
		}
		fees = append(fees, &biz.OrderFee{ID: item.ID, Direction: biz.OrderFeeDirection(item.Direction), Currency: item.Currency, ExchangeRate: rate})
	}
	return fees, nil
}

func saveFeeFinanceTerms(ctx context.Context, client *ent.Client, item *ent.OrderFee, fee *biz.OrderFee, row biz.OrderFeeFinanceTermsAdjustment) error {
	update := client.OrderFee.UpdateOne(item).
		SetBaseCurrencyAmount(fee.BaseCurrencyAmount.StringFixed(8)).
		SetVersion(fee.Version)
	if row.ChangesExchangeRate() {
		update.SetExchangeRate(fee.ExchangeRate.StringFixed(8)).
			SetExchangeRateSource(feeent.ExchangeRateSource(fee.ExchangeRateSource)).
			SetExchangeRateDate(fee.ExchangeRateDate).
			SetNillableExchangeRateSettingID(fee.ExchangeRateSettingID)
		if fee.ExchangeRateSettingID == nil {
			update.ClearExchangeRateSettingID()
		}
	}
	if row.TaxRate != nil {
		update.SetTaxRate(fee.TaxRate.StringFixed(2)).
			SetTotalAmount(fee.TotalAmount.StringFixed(8)).
			SetNetAmount(fee.NetAmount.StringFixed(8)).
			SetTaxAmount(fee.TaxAmount.StringFixed(8))
	}
	return update.Exec(ctx)
}
