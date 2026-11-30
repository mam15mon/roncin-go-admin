package biz

import (
	"context"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

type CommissionEstimate struct {
	CoverageTo, BaseCurrency                        string
	TotalCommissionAmount, TotalCNYCommissionAmount decimal.Decimal
	Lines                                           []*FinanceCommissionApplicationLine
}
type CommissionManualAdjustment struct {
	ID, OrganizationID, EmployeeID  uuid.UUID
	Direction, BaseCurrency, Reason string
	EmployeeName                    string
	CreatedAt                       time.Time
	Amount                          decimal.Decimal
	Version                         uint64
	CanDelete                       bool
}

func (u *FinanceCommissionApplicationUsecase) PreviewMyApplication(ctx context.Context, scope WorkbenchScope) (*CommissionEstimate, error) {
	if !validWorkbenchScope(scope) {
		return nil, ErrWorkbenchInvalid
	}
	if !scope.CanOperateBusiness {
		return nil, ErrOperatingCompanyRequired
	}
	_, cutoff, _ := CommissionApplicationPeriod(scope.Today)
	return u.repo.Estimate(ctx, scope, cutoff)
}

func (u *FinanceCommissionApplicationUsecase) PreviewResubmission(ctx context.Context, scope WorkbenchScope, id uuid.UUID, expectedVersion uint64) (*CommissionEstimate, error) {
	if !validWorkbenchScope(scope) || id == uuid.Nil || expectedVersion == 0 {
		return nil, ErrCommissionApplicationInvalid
	}
	if !scope.CanOperateBusiness {
		return nil, ErrOperatingCompanyRequired
	}
	return u.repo.PreviewResubmission(ctx, scope, id, expectedVersion)
}

func (u *FinanceCommissionApplicationUsecase) EstimateMine(ctx context.Context, scope WorkbenchScope) (*CommissionEstimate, error) {
	if !validWorkbenchScope(scope) {
		return nil, ErrWorkbenchInvalid
	}
	if !scope.CanOperateBusiness {
		return nil, ErrOperatingCompanyRequired
	}
	return u.repo.Estimate(ctx, scope, scope.Today)
}

func (u *FinanceCommissionApplicationUsecase) EstimateForEmployee(ctx context.Context, organizationID, employeeID uuid.UUID, now time.Time) (*CommissionEstimate, error) {
	if organizationID == uuid.Nil || employeeID == uuid.Nil || now.IsZero() {
		return nil, ErrCommissionApplicationInvalid
	}
	scope := WorkbenchScope{OrganizationID: organizationID, UserID: employeeID, Today: FinanceBusinessDate(now), Now: now}
	return u.repo.Estimate(ctx, scope, scope.Today)
}

func (u *FinanceCommissionApplicationUsecase) DeleteApplication(ctx context.Context, scope WorkbenchScope, id uuid.UUID, expectedVersion uint64) error {
	if !validWorkbenchScope(scope) || id == uuid.Nil || expectedVersion == 0 {
		return ErrCommissionApplicationInvalid
	}
	if !scope.CanOperateBusiness {
		return ErrOperatingCompanyRequired
	}
	return u.repo.DeleteApplication(ctx, scope, id, expectedVersion)
}

func (u *FinanceCommissionApplicationUsecase) MarkPaid(ctx context.Context, organizationIDs []uuid.UUID, actor uuid.UUID, versions map[uuid.UUID]uint64) error {
	if !validCommissionOrganizationIDs(organizationIDs) || actor == uuid.Nil || len(versions) == 0 || len(versions) > MaxListPageSize {
		return ErrCommissionApplicationInvalid
	}
	for id, version := range versions {
		if id == uuid.Nil || version == 0 {
			return ErrCommissionApplicationInvalid
		}
	}
	return u.repo.MarkPaid(ctx, organizationIDs, actor, versions)
}

func (u *FinanceCommissionApplicationUsecase) ListManual(ctx context.Context, organizationIDs []uuid.UUID, employee uuid.UUID, page, size int) ([]*CommissionManualAdjustment, int, error) {
	if !validCommissionOrganizationIDs(organizationIDs) || !ValidListPagination(page, size) {
		return nil, 0, ErrCommissionApplicationInvalid
	}
	return u.repo.ListManual(ctx, organizationIDs, employee, page, size)
}

func (u *FinanceCommissionApplicationUsecase) CreateManual(ctx context.Context, organizationID, actor, employee uuid.UUID, direction string, amount decimal.Decimal, reason, idempotencyKey string) (*CommissionManualAdjustment, error) {
	if organizationID == uuid.Nil || actor == uuid.Nil || employee == uuid.Nil ||
		(direction != "INCREASE" && direction != "DECREASE") || !amount.IsPositive() || amount.Exponent() < -8 || !amount.LessThan(decimal.New(1, 20)) ||
		strings.TrimSpace(reason) == "" || len(reason) > 500 || strings.TrimSpace(idempotencyKey) == "" || len(idempotencyKey) > 128 {
		return nil, ErrCommissionApplicationInvalid
	}
	return u.repo.CreateManual(ctx, organizationID, actor, employee, direction, amount, reason, idempotencyKey)
}

func (u *FinanceCommissionApplicationUsecase) DeleteManual(ctx context.Context, organizationIDs []uuid.UUID, actor, id uuid.UUID, expectedVersion uint64) error {
	if !validCommissionOrganizationIDs(organizationIDs) || actor == uuid.Nil || id == uuid.Nil || expectedVersion == 0 {
		return ErrCommissionApplicationInvalid
	}
	return u.repo.DeleteManual(ctx, organizationIDs, actor, id, expectedVersion)
}
