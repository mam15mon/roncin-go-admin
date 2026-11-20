package data

import (
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	"github.com/shopspring/decimal"
)

func financeCommissionApplicationToBiz(item *ent.FinanceCommissionApplication) *biz.FinanceCommissionApplication {
	total, _ := decimalOf(item.TotalCommissionAmount)
	totalCNY, _ := decimalOf(item.TotalCnyCommissionAmount)
	return &biz.FinanceCommissionApplication{
		PaidAt: item.PaidAt, PaidBy: item.PaidBy,
		ID:                       item.ID,
		OrganizationID:           item.OrganizationID,
		EmployeeID:               item.EmployeeID,
		ApplicationMonth:         item.ApplicationMonth,
		CoverageTo:               item.CoverageTo,
		Status:                   biz.CommissionApplicationStatus(item.Status),
		Version:                  item.Version,
		LineCount:                item.LineCount,
		BaseCurrency:             item.BaseCurrency,
		TotalCommissionAmount:    total,
		TotalCNYCommissionAmount: totalCNY,
		SubmittedAt:              item.SubmittedAt,
		SubmittedBy:              item.SubmittedBy,
		DecidedAt:                item.DecidedAt,
		DecidedBy:                item.DecidedBy,
		DecisionReason:           item.DecisionReason,
		CreatedAt:                item.CreatedAt,
		UpdatedAt:                item.UpdatedAt,
	}
}

func financeCommissionApplicationLineToBiz(item *ent.FinanceCommissionApplicationLine) (*biz.FinanceCommissionApplicationLine, error) {
	amount, err := decimalOf(item.CommissionAmount)
	if err != nil {
		return nil, err
	}
	cnyAmount, err := decimalOf(item.CnyCommissionAmount)
	if err != nil {
		return nil, err
	}
	values := make([]decimal.Decimal, 0, 6)
	for _, raw := range []string{item.CumulativeAmount, item.PreviouslyAppliedAmount, item.ReceivableSnapshot, item.PayableSnapshot, item.RealizedRevenueSnapshot, item.CnyExchangeRate} {
		value, parseErr := decimalOf(raw)
		if parseErr != nil {
			return nil, parseErr
		}
		values = append(values, value)
	}
	return &biz.FinanceCommissionApplicationLine{
		ID: item.ID, OrganizationID: item.OrganizationID, EmployeeID: item.EmployeeID, ApplicationID: item.ApplicationID,
		OrderID: item.OrderID, OrderNo: item.OrderNo, LineType: string(item.LineType), ManualAdjustmentID: item.ManualAdjustmentID,
		RulesSnapshot: item.RulesSnapshot, ManualReason: item.ManualReason, PersonnelRole: biz.CommissionPersonnelRole(item.PersonnelRole),
		BaseCurrency: item.BaseCurrency, CommissionAmount: amount, CNYCommissionAmount: cnyAmount, CreatedAt: item.CreatedAt,
		CumulativeAmount: values[0], PreviouslyAppliedAmount: values[1],
		ReceivableSnapshot: values[2], PayableSnapshot: values[3],
		RealizedRevenueSnapshot: values[4], CNYExchangeRate: values[5],
	}, nil
}
