package data

import (
	"context"
	"encoding/json"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/go-kratos/kratos/v3/errors"
	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	billent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financebill"
	billline "github.com/roncin/roncin-go-admin/server/internal/data/ent/financebillline"
	app "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecommissionapplication"
	line "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecommissionapplicationline"
	manual "github.com/roncin/roncin-go-admin/server/internal/data/ent/financecommissionmanualadjustment"
	nettingent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financenetting"
	nettingallocation "github.com/roncin/roncin-go-admin/server/internal/data/ent/financenettingallocation"
	verificationent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeverification"
	verificationallocation "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeverificationallocation"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/order"
	attr "github.com/roncin/roncin-go-admin/server/internal/data/ent/ordercommissionattribution"
	orgent "github.com/roncin/roncin-go-admin/server/internal/data/ent/organization"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/predicate"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/user"
	"github.com/shopspring/decimal"
)

func (r *financeCommissionApplicationRepo) Estimate(ctx context.Context, scope biz.WorkbenchScope, cutoff string) (*biz.CommissionEstimate, error) {
	if parsed, err := time.Parse(time.DateOnly, cutoff); scope.OrganizationID == uuid.Nil || scope.UserID == uuid.Nil || err != nil || parsed.Format(time.DateOnly) != cutoff {
		return nil, biz.ErrCommissionApplicationInvalid
	}
	var result *biz.CommissionEstimate
	err := r.data.withReadSnapshot(ctx, func(readCtx context.Context) error {
		c, e := r.data.client(readCtx)
		if e != nil {
			return e
		}
		result, e = r.estimate(readCtx, c, scope, cutoff, uuid.Nil)
		return e
	})
	return result, err
}

func (r *financeCommissionApplicationRepo) PreviewResubmission(ctx context.Context, scope biz.WorkbenchScope, id uuid.UUID, version uint64) (*biz.CommissionEstimate, error) {
	var result *biz.CommissionEstimate
	err := r.data.withReadSnapshot(ctx, func(readCtx context.Context) error {
		c, err := r.data.client(readCtx)
		if err != nil {
			return err
		}
		existing, err := rejectedApplication(readCtx, c.FinanceCommissionApplication.Query(), scope, id, version)
		if err != nil {
			return err
		}
		result, err = r.estimate(readCtx, c, scope, existing.CoverageTo, existing.ID)
		return err
	})
	return result, err
}

func rejectedApplication(ctx context.Context, query *ent.FinanceCommissionApplicationQuery, scope biz.WorkbenchScope, id uuid.UUID, version uint64) (*ent.FinanceCommissionApplication, error) {
	existing, err := query.Where(app.IDEQ(id), app.OrganizationIDEQ(scope.OrganizationID), app.EmployeeIDEQ(scope.UserID)).Only(ctx)
	if err != nil {
		return nil, mapEntError(err, biz.ErrCommissionApplicationNotFound, nil)
	}
	if existing.Version != version || existing.Status != app.StatusREJECTED {
		return nil, biz.ErrCommissionApplicationStatusConflict
	}
	return existing, nil
}

// estimate 在一个一致读快照内计算当前经济事实，截止日仅筛选仍有效的回款切片。
func (r *financeCommissionApplicationRepo) estimate(ctx context.Context, c *ent.Client, scope biz.WorkbenchScope, cutoff string, resubmissionID uuid.UUID) (*biz.CommissionEstimate, error) {
	base, err := organizationBaseCurrency(ctx, c, scope.OrganizationID)
	if err != nil {
		return nil, err
	}
	result := &biz.CommissionEstimate{CoverageTo: cutoff, BaseCurrency: base, Lines: []*biz.FinanceCommissionApplicationLine{}}
	previous, err := c.FinanceCommissionApplicationLine.Query().Where(line.OrganizationIDEQ(scope.OrganizationID), line.EmployeeIDEQ(scope.UserID), line.HasApplicationWith(app.StatusIn(app.StatusPENDING_REVIEW, app.StatusAPPROVED, app.StatusPAID))).All(ctx)
	if err != nil {
		return nil, err
	}
	type identity struct {
		order uuid.UUID
		role  string
	}
	amounts := map[identity]decimal.Decimal{}
	names := map[identity]string{}
	keys := map[identity]bool{}
	currentAttribution := map[identity]bool{}
	for _, p := range previous {
		if p.OrderID != nil {
			k := identity{*p.OrderID, p.PersonnelRole}
			previousAmount, parseErr := decimalOf(p.CommissionAmount)
			if parseErr != nil {
				return nil, parseErr
			}
			amounts[k] = amounts[k].Add(previousAmount)
			names[k] = p.OrderNo
		}
	}
	previousOrderIDs := make([]uuid.UUID, 0, len(amounts))
	for key, amount := range amounts {
		if !amount.IsZero() {
			keys[key] = true
			previousOrderIDs = append(previousOrderIDs, key.order)
		}
	}
	cutoffDate, err := time.ParseInLocation(time.DateOnly, cutoff, biz.ExchangeRateBusinessLocation())
	if err != nil {
		return nil, err
	}
	until := cutoffDate.AddDate(0, 0, 1)
	relevantOrder := []predicate.Order{order.HasFinanceBillLinesWith(billline.ActiveEQ(true), billline.HasBillWith(
		billent.Or(
			billent.HasVerificationAllocationsWith(verificationallocation.HasVerificationWith(verificationent.CreatedAtLT(until))),
			billent.HasNettingAllocationsWith(nettingallocation.HasNettingWith(nettingent.EffectiveAtLT(until))),
		),
	))}
	if len(previousOrderIDs) != 0 {
		relevantOrder = append(relevantOrder, order.IDIn(uniqueSortedUUIDs(previousOrderIDs)...))
	}
	attrs, err := c.OrderCommissionAttribution.Query().Where(
		attr.OrganizationIDEQ(scope.OrganizationID), attr.EmployeeIDEQ(scope.UserID),
		attr.HasOrderWith(order.OrganizationIDEQ(scope.OrganizationID), order.Or(relevantOrder...)),
	).WithOrder(func(q *ent.OrderQuery) { q.Select(order.FieldOrderNo) }).All(ctx)
	if err != nil {
		return nil, err
	}
	for _, a := range attrs {
		k := identity{a.OrderID, string(a.PersonnelRole)}
		currentAttribution[k] = true
		keys[k] = true
		if a.Edges.Order != nil {
			names[k] = a.Edges.Order.OrderNo
		}
	}
	ordered := []identity{}
	for k := range keys {
		ordered = append(ordered, k)
	}
	sort.Slice(ordered, func(i, j int) bool {
		if ordered[i].order != ordered[j].order {
			return ordered[i].order.String() < ordered[j].order.String()
		}
		return ordered[i].role < ordered[j].role
	})
	type ruleIdentity struct {
		role, date string
	}
	// 缓存仅属于本次一致快照；无适用方案也缓存，避免重复查询同日同岗。
	rulesByDate := make(map[ruleIdentity]*ent.FinanceCommissionRule)
	projections := make(map[uuid.UUID]*biz.CommissionEconomicOrderProjection)
	for _, k := range ordered {
		p, loaded := projections[k.order]
		if !loaded {
			p, err = loadCommissionEconomicProjection(ctx, c, k.order, until)
			if err != nil {
				return nil, err
			}
			projections[k.order] = p
		}
		if p.BaseCurrency != "" && p.BaseCurrency != base {
			return nil, biz.ErrCommissionBaseCurrencyMismatch
		}
		slices := []biz.CommissionAccrualSlice{}
		missingDates := []string{}
		for _, q := range p.Quotas {
			date := biz.FinanceBusinessDate(q.EffectiveAt)
			if !currentAttribution[k] || !q.BaseQuota.IsPositive() {
				continue
			}
			ruleKey := ruleIdentity{role: k.role, date: date}
			ru, loaded := rulesByDate[ruleKey]
			if !loaded {
				var ruleErr error
				ru, _, ruleErr = resolveCommissionRuleForDate(ctx, commissionStoreFromClient(c), scope.OrganizationID, scope.UserID, biz.CommissionPersonnelRole(k.role), date, false)
				if ruleErr != nil && !errors.Is(ruleErr, biz.ErrCommissionRuleNotResolved) {
					return nil, ruleErr
				}
				rulesByDate[ruleKey] = ru
			}
			if ru == nil {
				missingDates = append(missingDates, date)
				continue
			}
			rate, e := decimalOf(ru.RatePercent)
			if e != nil {
				return nil, e
			}
			slices = append(slices, biz.CommissionAccrualSlice{EffectiveDate: date, Revenue: q.BaseQuota, RuleID: ru.ID, RuleVersion: ru.Version, Basis: biz.CommissionCalculationBasis(ru.CalculationBasis), RatePercent: rate})
		}
		cumulative, bases, e := biz.AccrueOrderCommission(p.Receivable, p.Payable, slices)
		if e != nil {
			return nil, e
		}
		amount := cumulative.Sub(amounts[k])
		if amount.IsZero() {
			continue
		}
		rules, e := json.Marshal(struct {
			Slices           []biz.CommissionAccrualSlice `json:"slices"`
			MissingRuleDates []string                     `json:"missingRuleDates"`
			Bases            []biz.CommissionAccrualBasis `json:"bases"`
		}{slices, missingDates, bases})
		if e != nil {
			return nil, e
		}
		id := k.order
		l := &biz.FinanceCommissionApplicationLine{LineType: "ORDER", OrderID: &id, OrderNo: names[k], PersonnelRole: biz.CommissionPersonnelRole(k.role), BaseCurrency: base, CommissionAmount: amount, CumulativeAmount: cumulative, PreviouslyAppliedAmount: amounts[k], ReceivableSnapshot: p.Receivable, PayableSnapshot: p.Payable, RulesSnapshot: string(rules)}
		for _, slice := range slices {
			l.RealizedRevenueSnapshot = l.RealizedRevenueSnapshot.Add(slice.Revenue)
		}
		result.Lines = append(result.Lines, l)
	}
	// 重提预览视同释放原单占用的奖惩，其他申请的占用继续有效。
	occupied := manual.HasApplicationLines()
	if resubmissionID != uuid.Nil {
		occupied = manual.HasApplicationLinesWith(line.ApplicationIDNEQ(resubmissionID))
	}
	adjustments, err := c.FinanceCommissionManualAdjustment.Query().Where(manual.OrganizationIDEQ(scope.OrganizationID), manual.EmployeeIDEQ(scope.UserID), manual.Not(occupied)).Order(manual.ByID()).All(ctx)
	if err != nil {
		return nil, err
	}
	for _, a := range adjustments {
		if a.BaseCurrency != base {
			return nil, biz.ErrCommissionBaseCurrencyMismatch
		}
		amount, parseErr := decimalOf(a.Amount)
		if parseErr != nil {
			return nil, parseErr
		}
		if a.Direction == manual.DirectionDECREASE {
			amount = amount.Neg()
		}
		id := a.ID
		result.Lines = append(result.Lines, &biz.FinanceCommissionApplicationLine{LineType: "MANUAL", ManualAdjustmentID: &id, ManualReason: a.Reason, BaseCurrency: base, CommissionAmount: amount})
	}
	if len(result.Lines) == 0 {
		return result, nil
	}
	rate, e := resolveMonthlyCNYRate(ctx, c, scope.OrganizationID, base, cutoff)
	if e != nil {
		return nil, e
	}
	for _, l := range result.Lines {
		l.CNYExchangeRate = rate
		l.CNYCommissionAmount = l.CommissionAmount.Mul(rate).RoundBank(8)
		result.TotalCommissionAmount = result.TotalCommissionAmount.Add(l.CommissionAmount)
		result.TotalCNYCommissionAmount = result.TotalCNYCommissionAmount.Add(l.CNYCommissionAmount)
	}
	return result, nil
}
func organizationBaseCurrency(ctx context.Context, c *ent.Client, id uuid.UUID) (string, error) {
	o, e := c.Organization.Query().Where(orgent.IDEQ(id)).Only(ctx)
	if e != nil {
		return "", e
	}
	if o.BaseCurrency == nil {
		return "", biz.ErrCommissionBaseCurrencyMismatch
	}
	return *o.BaseCurrency, nil
}
func resolveMonthlyCNYRate(ctx context.Context, c *ent.Client, org uuid.UUID, base, date string) (decimal.Decimal, error) {
	if base == "CNY" {
		return decimal.NewFromInt(1), nil
	}
	lookup, err := parseExchangeRateStorageTime(date)
	if err != nil {
		return decimal.Zero, err
	}
	// 汇率配置以公司本位币为目标币；CNY→本位币的倒数即本位币→CNY。
	rate, _, _, found, err := resolveWeeklyRowWithClient(ctx, c, false, org, biz.OrderFeeReceivable, "CNY", base, lookup)
	if err != nil {
		return decimal.Zero, err
	}
	if !found || !rate.IsPositive() {
		return decimal.Zero, biz.NewExchangeRateMissingForScene("CNY", date, biz.OrderFeeReceivable, biz.ExchangeRateMissingSceneCommission)
	}
	return decimal.NewFromInt(1).DivRound(rate, 8), nil
}
func (r *financeCommissionApplicationRepo) Submit(ctx context.Context, s biz.WorkbenchScope) (*biz.FinanceCommissionApplication, error) {
	return r.submit(ctx, s, uuid.Nil, 0)
}
func (r *financeCommissionApplicationRepo) Resubmit(ctx context.Context, s biz.WorkbenchScope, id uuid.UUID, v uint64) (*biz.FinanceCommissionApplication, error) {
	return r.submit(ctx, s, id, v)
}
func (r *financeCommissionApplicationRepo) submit(ctx context.Context, s biz.WorkbenchScope, old uuid.UUID, v uint64) (*biz.FinanceCommissionApplication, error) {
	month, cutoff, ok := biz.CommissionApplicationPeriod(s.Today)
	if !ok {
		return nil, biz.ErrCommissionApplicationInvalid
	}
	var out *biz.FinanceCommissionApplication
	err := r.data.withWriteSnapshot(ctx, func(tc context.Context) error {
		c, e := r.data.client(tc)
		if e != nil {
			return e
		}
		if _, e = lockApplicationMembership(tc, c, s.OrganizationID, s.UserID); e != nil {
			return e
		}
		var existing *ent.FinanceCommissionApplication
		if old != uuid.Nil {
			existing, e = rejectedApplication(tc, c.FinanceCommissionApplication.Query().ForUpdate(), s, old, v)
			if e != nil {
				return e
			}
			cutoff = existing.CoverageTo
			// 释放本单占用的奖惩以便纳入重算。重算或写入失败会一起回滚。
			if _, e = c.FinanceCommissionApplicationLine.Delete().Where(line.ApplicationIDEQ(existing.ID)).Exec(tc); e != nil {
				return e
			}
		} else {
			exists, err := c.FinanceCommissionApplication.Query().
				Where(app.OrganizationIDEQ(s.OrganizationID), app.EmployeeIDEQ(s.UserID), app.ApplicationMonthEQ(month)).Exist(tc)
			if err != nil {
				return err
			}
			if exists {
				return biz.ErrCommissionApplicationConflict
			}
		}
		estimate, e := r.estimate(tc, c, s, cutoff, uuid.Nil)
		if e != nil {
			return e
		}
		if len(estimate.Lines) == 0 {
			return biz.ErrCommissionApplicationEmpty
		}
		if estimate.TotalCommissionAmount.IsNegative() {
			return biz.ErrCommissionApplicationNegative
		}
		now := time.Now().UTC()
		var h *ent.FinanceCommissionApplication
		action := "finance.commission_application.submit"
		details := map[string]string{}
		if existing == nil {
			h, e = c.FinanceCommissionApplication.Create().
				SetOrganizationID(s.OrganizationID).SetEmployeeID(s.UserID).SetApplicationMonth(month).
				SetCoverageTo(cutoff).SetStatus(app.StatusPENDING_REVIEW).SetVersion(1).
				SetLineCount(len(estimate.Lines)).SetBaseCurrency(estimate.BaseCurrency).
				SetTotalCommissionAmount(estimate.TotalCommissionAmount.StringFixed(8)).
				SetTotalCnyCommissionAmount(estimate.TotalCNYCommissionAmount.StringFixed(8)).
				SetSubmittedAt(now).SetSubmittedBy(s.UserID).Save(tc)
		} else {
			if existing.BaseCurrency != estimate.BaseCurrency {
				return biz.ErrCommissionBaseCurrencyMismatch
			}
			h, e = c.FinanceCommissionApplication.UpdateOne(existing).
				SetStatus(app.StatusPENDING_REVIEW).SetVersion(existing.Version + 1).
				SetLineCount(len(estimate.Lines)).
				SetTotalCommissionAmount(estimate.TotalCommissionAmount.StringFixed(8)).
				SetTotalCnyCommissionAmount(estimate.TotalCNYCommissionAmount.StringFixed(8)).Save(tc)
			action = "finance.commission_application.resubmit"
			details["previous_version"] = strconv.FormatUint(existing.Version, 10)
			if existing.DecisionReason != nil {
				details["previous_decision_reason"] = *existing.DecisionReason
			}
		}
		if e != nil {
			return mapEntError(e, nil, biz.ErrCommissionApplicationConflict)
		}
		for _, l := range estimate.Lines {
			_, e = c.FinanceCommissionApplicationLine.Create().SetOrganizationID(s.OrganizationID).SetEmployeeID(s.UserID).SetApplicationID(h.ID).SetLineType(line.LineType(l.LineType)).SetNillableOrderID(l.OrderID).SetOrderNo(l.OrderNo).SetPersonnelRole(string(l.PersonnelRole)).SetNillableManualAdjustmentID(l.ManualAdjustmentID).SetBaseCurrency(l.BaseCurrency).SetCommissionAmount(l.CommissionAmount.StringFixed(8)).SetCnyCommissionAmount(l.CNYCommissionAmount.StringFixed(8)).SetCnyExchangeRate(l.CNYExchangeRate.StringFixed(8)).SetCumulativeAmount(l.CumulativeAmount.StringFixed(8)).SetPreviouslyAppliedAmount(l.PreviouslyAppliedAmount.StringFixed(8)).SetReceivableSnapshot(l.ReceivableSnapshot.StringFixed(8)).SetPayableSnapshot(l.PayableSnapshot.StringFixed(8)).SetRealizedRevenueSnapshot(l.RealizedRevenueSnapshot.StringFixed(8)).SetRulesSnapshot(l.RulesSnapshot).SetManualReason(l.ManualReason).Save(tc)
			if e != nil {
				return e
			}
		}
		out = financeCommissionApplicationToBiz(h)
		details["version"] = strconv.FormatUint(h.Version, 10)
		return monthlyAudit(tc, c, s.OrganizationID, s.UserID, h.ID, action, details)
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}
func monthlyAudit(ctx context.Context, c *ent.Client, org, actor, id uuid.UUID, action string, details map[string]string) error {
	resource := "finance_commission_application"
	if strings.HasPrefix(action, "finance.commission_manual.") {
		resource = "finance_commission_manual_adjustment"
	}
	return writeAudit(ctx, c.AuditLog, &biz.AuditEvent{OrganizationID: &org, UserID: &actor, ResourceType: resource, ResourceID: id.String(), Action: action, Result: "success", Details: details})
}
func (r *financeCommissionApplicationRepo) Approve(ctx context.Context, orgs []uuid.UUID, actor, id uuid.UUID, v uint64) (*biz.FinanceCommissionApplication, error) {
	return r.decide(ctx, orgs, actor, id, v, true, "")
}
func (r *financeCommissionApplicationRepo) Reject(ctx context.Context, orgs []uuid.UUID, actor, id uuid.UUID, v uint64, reason string) (*biz.FinanceCommissionApplication, error) {
	return r.decide(ctx, orgs, actor, id, v, false, reason)
}
func (r *financeCommissionApplicationRepo) decide(ctx context.Context, orgs []uuid.UUID, actor, id uuid.UUID, v uint64, approve bool, reason string) (*biz.FinanceCommissionApplication, error) {
	var out *biz.FinanceCommissionApplication
	e := r.data.WithTx(ctx, func(tx *ent.Tx) error {
		query := tx.FinanceCommissionApplication.Query().Where(app.IDEQ(id), app.OrganizationIDIn(orgs...))
		target, err := query.Clone().Select(app.FieldEmployeeID).Only(ctx)
		if err != nil {
			return mapEntError(err, biz.ErrCommissionApplicationNotFound, nil)
		}
		if _, err := lockCommissionUsers(ctx, tx.Client(), []uuid.UUID{target.EmployeeID}); err != nil {
			return err
		}
		h, e := query.ForUpdate().Only(ctx)
		if e != nil {
			return mapEntError(e, biz.ErrCommissionApplicationNotFound, nil)
		}
		if h.Version != v || h.Status != app.StatusPENDING_REVIEW {
			return biz.ErrCommissionApplicationStatusConflict
		}
		status := app.StatusAPPROVED
		if !approve {
			status = app.StatusREJECTED
		}
		h, e = tx.FinanceCommissionApplication.UpdateOne(h).SetStatus(status).SetDecisionReason(reason).SetDecidedBy(actor).SetDecidedAt(time.Now().UTC()).AddVersion(1).Save(ctx)
		if e != nil {
			return e
		}
		out = financeCommissionApplicationToBiz(h)
		action := "finance.commission_application.reject"
		details := map[string]string{"version": strconv.FormatUint(h.Version, 10)}
		if approve {
			action = "finance.commission_application.approve"
		} else {
			details["decision_reason"] = reason
		}
		return monthlyAudit(ctx, tx.Client(), h.OrganizationID, actor, id, action, details)
	})
	return out, e
}
func (r *financeCommissionApplicationRepo) DeleteApplication(ctx context.Context, s biz.WorkbenchScope, id uuid.UUID, v uint64) error {
	return r.data.WithTx(ctx, func(tx *ent.Tx) error {
		if _, e := lockApplicationMembership(ctx, tx.Client(), s.OrganizationID, s.UserID); e != nil {
			return e
		}
		h, e := tx.FinanceCommissionApplication.Query().Where(app.IDEQ(id), app.OrganizationIDEQ(s.OrganizationID), app.EmployeeIDEQ(s.UserID)).ForUpdate().Only(ctx)
		if e != nil {
			return biz.ErrCommissionApplicationNotFound
		}
		if h.Version != v || (h.Status != app.StatusPENDING_REVIEW && h.Status != app.StatusREJECTED) {
			return biz.ErrCommissionApplicationStatusConflict
		}
		if _, e = tx.FinanceCommissionApplicationLine.Delete().Where(line.ApplicationIDEQ(id)).Exec(ctx); e != nil {
			return e
		}
		if e = tx.FinanceCommissionApplication.DeleteOneID(id).Exec(ctx); e != nil {
			return e
		}
		return monthlyAudit(ctx, tx.Client(), s.OrganizationID, s.UserID, id, "finance.commission_application.delete", nil)
	})
}
func (r *financeCommissionApplicationRepo) MarkPaid(ctx context.Context, orgs []uuid.UUID, actor uuid.UUID, versions map[uuid.UUID]uint64) error {
	ids := make([]uuid.UUID, 0, len(versions))
	for id := range versions {
		ids = append(ids, id)
	}
	sort.Slice(ids, func(i, j int) bool { return ids[i].String() < ids[j].String() })
	return r.data.WithTx(ctx, func(tx *ent.Tx) error {
		headers, err := tx.FinanceCommissionApplication.Query().
			Where(app.IDIn(ids...), app.OrganizationIDIn(orgs...)).Select(app.FieldEmployeeID).All(ctx)
		if err != nil {
			return err
		}
		if len(headers) != len(ids) {
			return biz.ErrCommissionApplicationNotFound
		}
		employeeIDs := make([]uuid.UUID, 0, len(headers))
		for _, h := range headers {
			employeeIDs = append(employeeIDs, h.EmployeeID)
		}
		if _, err := lockCommissionUsers(ctx, tx.Client(), employeeIDs); err != nil {
			return err
		}
		for _, id := range ids {
			h, e := tx.FinanceCommissionApplication.Query().Where(app.IDEQ(id), app.OrganizationIDIn(orgs...)).ForUpdate().Only(ctx)
			if e != nil {
				return biz.ErrCommissionApplicationNotFound
			}
			if h.Version != versions[id] || h.Status != app.StatusAPPROVED {
				return biz.ErrCommissionApplicationStatusConflict
			}
			if e = tx.FinanceCommissionApplication.UpdateOne(h).SetStatus(app.StatusPAID).SetPaidAt(time.Now().UTC()).SetPaidBy(actor).AddVersion(1).Exec(ctx); e != nil {
				return e
			}
			if e = monthlyAudit(ctx, tx.Client(), h.OrganizationID, actor, id, "finance.commission_application.pay", map[string]string{"version": strconv.FormatUint(h.Version+1, 10)}); e != nil {
				return e
			}
		}
		return nil
	})
}
func (r *financeCommissionApplicationRepo) ListManual(ctx context.Context, orgs []uuid.UUID, employee uuid.UUID, page, size int) ([]*biz.CommissionManualAdjustment, int, error) {
	c, e := r.data.client(ctx)
	if e != nil {
		return nil, 0, e
	}
	q := c.FinanceCommissionManualAdjustment.Query().Where(manual.OrganizationIDIn(orgs...))
	if employee != uuid.Nil {
		q.Where(manual.EmployeeIDEQ(employee))
	}
	total, e := q.Clone().Count(ctx)
	if e != nil {
		return nil, 0, e
	}
	rows, e := q.WithApplicationLines().Order(manual.ByCreatedAt()).Offset((page - 1) * size).Limit(size).All(ctx)
	if e != nil {
		return nil, 0, e
	}
	employeeIDs := []uuid.UUID{}
	for _, a := range rows {
		employeeIDs = append(employeeIDs, a.EmployeeID)
	}
	employees, e := c.User.Query().Where(user.IDIn(employeeIDs...)).All(ctx)
	if e != nil {
		return nil, 0, e
	}
	names := map[uuid.UUID]string{}
	for _, employee := range employees {
		names[employee.ID] = employee.DisplayName
	}
	out := []*biz.CommissionManualAdjustment{}
	for _, a := range rows {
		adjustment, err := commissionManualAdjustmentToBiz(a, names[a.EmployeeID])
		if err != nil {
			return nil, 0, err
		}
		out = append(out, adjustment)
	}
	return out, total, nil
}

func commissionManualAdjustmentToBiz(row *ent.FinanceCommissionManualAdjustment, employeeName string) (*biz.CommissionManualAdjustment, error) {
	amount, err := decimalOf(row.Amount)
	if err != nil {
		return nil, err
	}
	return &biz.CommissionManualAdjustment{
		ID: row.ID, OrganizationID: row.OrganizationID, EmployeeID: row.EmployeeID, EmployeeName: employeeName,
		Direction: string(row.Direction), Amount: amount, BaseCurrency: row.BaseCurrency, Reason: row.Reason,
		CreatedAt: row.CreatedAt, Version: 1, CanDelete: len(row.Edges.ApplicationLines) == 0,
	}, nil
}

func (r *financeCommissionApplicationRepo) CreateManual(ctx context.Context, organizationID, actor, employeeID uuid.UUID, direction string, amount decimal.Decimal, reason, idempotencyKey string) (*biz.CommissionManualAdjustment, error) {
	var result *biz.CommissionManualAdjustment
	err := r.data.WithTx(ctx, func(tx *ent.Tx) error {
		employee, err := lockApplicationMembership(ctx, tx.Client(), organizationID, employeeID)
		if err != nil {
			return err
		}
		existing, err := tx.FinanceCommissionManualAdjustment.Query().Where(
			manual.OrganizationIDEQ(organizationID), manual.IdempotencyKeyEQ(idempotencyKey),
		).WithApplicationLines().Only(ctx)
		if err == nil {
			result, err = commissionManualAdjustmentToBiz(existing, employee.DisplayName)
			if err != nil {
				return err
			}
			if result.EmployeeID != employeeID || result.Direction != direction || !result.Amount.Equal(amount) || result.Reason != reason {
				return biz.ErrCommissionApplicationConflict
			}
			return nil
		}
		if !ent.IsNotFound(err) {
			return err
		}
		baseCurrency, err := organizationBaseCurrency(ctx, tx.Client(), organizationID)
		if err != nil {
			return err
		}
		created, err := tx.FinanceCommissionManualAdjustment.Create().
			SetOrganizationID(organizationID).
			SetEmployeeID(employeeID).
			SetCreatedBy(actor).
			SetDirection(manual.Direction(direction)).
			SetAmount(amount.StringFixed(8)).
			SetBaseCurrency(baseCurrency).
			SetReason(reason).
			SetIdempotencyKey(idempotencyKey).
			Save(ctx)
		if err != nil {
			return mapEntError(err, nil, biz.ErrCommissionApplicationConflict)
		}
		result, err = commissionManualAdjustmentToBiz(created, employee.DisplayName)
		if err != nil {
			return err
		}
		return monthlyAudit(ctx, tx.Client(), organizationID, actor, created.ID, "finance.commission_manual.create", nil)
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}
func (r *financeCommissionApplicationRepo) DeleteManual(ctx context.Context, orgs []uuid.UUID, actor, id uuid.UUID, version uint64) error {
	if version != 1 {
		return biz.ErrCommissionApplicationStatusConflict
	}
	return r.data.WithTx(ctx, func(tx *ent.Tx) error {
		a, e := tx.FinanceCommissionManualAdjustment.Query().Where(manual.IDEQ(id), manual.OrganizationIDIn(orgs...)).Only(ctx)
		if e != nil {
			return biz.ErrCommissionApplicationNotFound
		}
		// 与申请提交使用相同员工行锁，员工停用不阻止删除未被引用的奖惩。
		if _, e = lockCommissionUsers(ctx, tx.Client(), []uuid.UUID{a.EmployeeID}); e != nil {
			return e
		}
		a, e = tx.FinanceCommissionManualAdjustment.Query().Where(manual.IDEQ(id)).ForUpdate().Only(ctx)
		if e != nil {
			return biz.ErrCommissionApplicationNotFound
		}
		used, e := tx.FinanceCommissionApplicationLine.Query().Where(line.ManualAdjustmentIDEQ(id)).Exist(ctx)
		if e != nil {
			return e
		}
		if used {
			return biz.ErrCommissionApplicationStatusConflict
		}
		if e = tx.FinanceCommissionManualAdjustment.DeleteOneID(id).Exec(ctx); e != nil {
			return e
		}
		return monthlyAudit(ctx, tx.Client(), a.OrganizationID, actor, id, "finance.commission_manual.delete", nil)
	})
}
