package data

import (
	"context"
	"fmt"

	"github.com/google/uuid"

	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	financebilllineent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financebillline"
	applicationent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecommissionapplication"
	financecommissionlineent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecommissionapplicationline"
	orderfeeent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfee"
)

func (s *seaOrderSplitExecContext) lockFees(ctx context.Context) error {
	// 锁序 10：按主键锁定费用。
	fees, err := s.client.OrderFee.Query().
		Where(orderfeeent.OrderIDEQ(s.sourceOrder.ID)).
		Order(orderfeeent.ByID()).
		ForUpdate().
		All(ctx)
	if err != nil {
		return err
	}
	s.locked.feesByID = make(map[uuid.UUID]*ent.OrderFee, len(fees))
	for _, f := range fees {
		if f.CorrectionRequestID != nil || f.SupersededByRequestID != nil {
			return biz.ErrSeaOrderSplitBlocked
		}
		s.locked.feesByID[f.ID] = f
	}
	// 门禁方向：存在有效账单关联（活动账单行）的费用即已建账，
	// 拆票阻断；其余费用随拆票整行迁移并在锁内逐一核对乐观锁版本。
	feeIDs := make([]uuid.UUID, 0, len(fees))
	for _, f := range fees {
		feeIDs = append(feeIDs, f.ID)
	}
	occupied, occupiedErr := feeOccupiedSet(ctx, s.tx, feeIDs)
	if occupiedErr != nil {
		return occupiedErr
	}
	for _, f := range fees {
		if _, isBilled := occupied[f.ID]; isBilled {
			return biz.ErrSeaOrderSplitBlocked
		}
	}
	if s.input.ExpectedVersions.FeeVersions == nil || len(s.input.ExpectedVersions.FeeVersions) != len(fees) {
		return biz.ErrSeaOrderSplitVersionConflict
	}
	for _, f := range fees {
		expV, ok := s.input.ExpectedVersions.FeeVersions[f.ID]
		if !ok || expV == 0 || f.Version != expV {
			return biz.ErrSeaOrderSplitVersionConflict
		}
	}
	s.locked.fees = fees
	return nil
}

func (s *seaOrderSplitExecContext) checkDownstreamFinance(ctx context.Context) error {
	// 锁序 12: 下游门禁重验 (账单、核销、提成)
	hasActiveBillLine, err := s.client.FinanceBillLine.Query().
		Where(financebilllineent.OrderIDEQ(s.sourceOrder.ID), financebilllineent.ActiveEQ(true)).
		Exist(ctx)
	if err != nil {
		return err
	}
	if hasActiveBillLine {
		return biz.ErrSeaOrderSplitBlocked
	}

	hasCommission, err := s.client.FinanceCommissionApplicationLine.Query().
		Where(financecommissionlineent.OrderIDEQ(s.sourceOrder.ID), financecommissionlineent.HasApplicationWith(applicationent.StatusIn(applicationent.StatusPENDING_REVIEW, applicationent.StatusAPPROVED, applicationent.StatusPAID))).
		Exist(ctx)
	if err != nil {
		return err
	}
	if hasCommission {
		return biz.ErrSeaOrderSplitBlocked
	}
	return nil
}

func (s *seaOrderSplitExecContext) validateFeeAssignments() error {
	// 4. 迁移费用分配完整性与唯一性
	assignedFees := make(map[uuid.UUID]string)
	for _, res := range s.input.Results {
		for _, fID := range res.DraftFeeIDs {
			if _, exists := s.locked.feesByID[fID]; !exists {
				return biz.MetadataError(biz.ErrSeaOrderSplitInvalidArgument, map[string]string{
					"reason": "DRAFT_FEE_NOT_FOUND",
					"fee_id": fID.String(),
				})
			}
			if prevKey, seen := assignedFees[fID]; seen {
				return biz.MetadataError(biz.ErrSeaOrderSplitEntityCrossesResults, map[string]string{
					"reason":        "FEE_CROSSES_RESULTS",
					"fee_id":        fID.String(),
					"first_result":  prevKey,
					"second_result": res.ClientResultKey,
				})
			}
			assignedFees[fID] = res.ClientResultKey
		}
	}
	if len(assignedFees) != len(s.locked.fees) {
		return biz.MetadataError(biz.ErrSeaOrderSplitInvalidArgument, map[string]string{
			"reason":  "UNBILLED_FEE_ALLOCATION_INCOMPLETE",
			"message": "所有未取消费用必须分配且只能属于一个结果",
		})
	}
	return nil
}

func (s *seaOrderSplitExecContext) transferDraftFees(ctx context.Context) error {
	// 整行克隆未建账费用，方向、原币和金额随费用行保留。
	s.results.feeIDMaps = make(map[string]map[string]string)
	for _, res := range s.input.Results {
		s.results.feeIDMaps[res.ClientResultKey] = make(map[string]string)
		targetOrderID := s.results.orderIDs[res.ClientResultKey]
		if res.ResultRole == biz.ResultRoleCreated {
			for _, feeID := range res.DraftFeeIDs {
				oldFee := s.locked.feesByID[feeID]
				newFeeID := uuid.Must(uuid.NewV7())
				newFeeIdempotencyKey := fmt.Sprintf("%s:split:%s", oldFee.IdempotencyKey, res.ClientResultKey)

				createBuilder := s.client.OrderFee.Create().
					SetID(newFeeID).
					SetOrderID(targetOrderID).
					SetIdempotencyKey(newFeeIdempotencyKey).
					SetDirection(oldFee.Direction).
					SetNillableFeeSettingID(oldFee.FeeSettingID).
					SetFeeCode(oldFee.FeeCode).
					SetFeeName(oldFee.FeeName).
					SetNillableFeeNameEn(oldFee.FeeNameEn).
					SetSettlementPartyID(oldFee.SettlementPartyID).
					SetNillableBillingUnitID(oldFee.BillingUnitID).
					SetBillingUnit(oldFee.BillingUnit).
					SetNillableTaxRate(oldFee.TaxRate).
					SetNillableTaxableServiceName(oldFee.TaxableServiceName).
					SetQuantity(oldFee.Quantity).
					SetUnitPrice(oldFee.UnitPrice).
					SetTotalAmount(oldFee.TotalAmount).
					SetTaxInclusive(oldFee.TaxInclusive).
					SetNetAmount(oldFee.NetAmount).
					SetTaxAmount(oldFee.TaxAmount).
					SetCurrency(oldFee.Currency).
					SetExchangeRate(oldFee.ExchangeRate).
					SetExchangeRateSource(oldFee.ExchangeRateSource).
					SetExchangeRateDate(oldFee.ExchangeRateDate).
					SetNillableExchangeRateSettingID(oldFee.ExchangeRateSettingID).
					SetBaseCurrency(oldFee.BaseCurrency).
					SetBaseCurrencyAmount(oldFee.BaseCurrencyAmount).
					SetNote(oldFee.Note).
					SetVersion(1)

				if _, err := createBuilder.Save(ctx); err != nil {
					return err
				}

				if err := s.client.OrderFee.DeleteOneID(oldFee.ID).Exec(ctx); err != nil {
					return err
				}

				s.results.feeIDMaps[res.ClientResultKey][oldFee.ID.String()] = newFeeID.String()
			}
		}
	}

	// 费用迁移完成后，对取汇率日变化的订单（原票改配、新票改配）重取可更新费用的周汇率：
	// 沿用拆票已持有的来源订单锁，新订单为本事务新建；缺目标周汇率则整个拆票回滚。
	return refreshFeeRatesForOrders(ctx, s.tx, s.organizationID, s.actorID, s.rateRefreshOrderIDs)
}
