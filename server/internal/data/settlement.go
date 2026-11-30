package data

import (
	"context"
	"sort"
	"time"

	entsql "entgo.io/ent/dialect/sql"
	"github.com/google/uuid"
	"github.com/roncin/roncin-go-admin/server/internal/biz"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent"
	airhouseent "github.com/roncin/roncin-go-admin/server/internal/data/ent/airhousewaybill"
	airlinkent "github.com/roncin/roncin-go-admin/server/internal/data/ent/airmasterwaybillorderlink"
	feesettingent "github.com/roncin/roncin-go-admin/server/internal/data/ent/feesetting"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/financebill"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/financebillline"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/financeinvoice"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/financeinvoicebill"
	financeinvoicefeeallocationent "github.com/roncin/roncin-go-admin/server/internal/data/ent/financeinvoicefeeallocation"

	"github.com/roncin/roncin-go-admin/server/internal/data/ent/order"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfee"
	correctionent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfeecorrectionrequest"
	supplementent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderfeesupplementrequest"
	orderpersonnelent "github.com/roncin/roncin-go-admin/server/internal/data/ent/orderpersonnel"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/partner"
	partneralias "github.com/roncin/roncin-go-admin/server/internal/data/ent/partneralias"
	"github.com/roncin/roncin-go-admin/server/internal/data/ent/predicate"
	seahousebillent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seahousebill"
	seamasterbillorderlinkent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seamasterbillorderlink"
	seatransportexecutionent "github.com/roncin/roncin-go-admin/server/internal/data/ent/seatransportexecution"
	userent "github.com/roncin/roncin-go-admin/server/internal/data/ent/user"
	"github.com/shopspring/decimal"
)

type settlementRepo struct {
	data *Data
}

// feeLedgerFinancialProgressPredicate 将费用的账单、开票和实际收付款状态下推到数据库。
// 这里使用固定表名的相关子查询，是因为该组合状态并非单一 Ent 字段，无法用普通字段谓词表达。
// 无有效收付款核销时不因对冲变成已付款；有核销后再按扣除对冲的余额判断付清程度。
// 与 applyFeeLedgerBillProjection 和 biz.ResolveFeeLedgerFinancialProgress 保持同一口径。
func feeLedgerFinancialProgressPredicate(progress biz.FeeLedgerFinancialProgress) predicate.OrderFee {
	return func(selector *entsql.Selector) {
		feeID := selector.C(orderfee.FieldID)
		selector.Where(entsql.P(func(builder *entsql.Builder) {
			if progress == biz.FeeLedgerUnbilled {
				builder.WriteString("NOT EXISTS (SELECT 1 FROM finance_bill_lines AS fbl JOIN finance_bills AS fb ON fb.id = fbl.bill_id WHERE fbl.order_fee_id = ")
				builder.Ident(feeID)
				builder.WriteString(" AND fbl.active = TRUE)")
				return
			}

			builder.WriteString("EXISTS (SELECT 1 FROM finance_bill_lines AS fbl JOIN finance_bills AS fb ON fb.id = fbl.bill_id WHERE fbl.order_fee_id = ")
			builder.Ident(feeID)
			builder.WriteString(" AND fbl.active = TRUE AND ")
			if progress != biz.FeeLedgerInvoicedUnverified && progress != biz.FeeLedgerInvoicedPartiallyVerified && progress != biz.FeeLedgerCompleted {
				builder.WriteString("NOT ")
			}
			builder.WriteString("(COALESCE((SELECT SUM(fib.amount) FROM finance_invoice_bills AS fib JOIN finance_invoices AS fi ON fi.id=fib.invoice_id WHERE fib.bill_id=fb.id AND fib.active=TRUE AND fi.status=").Arg(financeinvoice.StatusISSUED).WriteString("),0) >= fb.total_amount) AND ")

			writeVerifiedAmount := func() {
				builder.WriteString("COALESCE((SELECT SUM(fva.amount) FROM finance_verification_allocations AS fva JOIN finance_verifications AS fv ON fv.id = fva.verification_id WHERE fva.bill_id = fb.id")
				builder.WriteString("), 0)")
			}
			writeSettledAmount := func() {
				builder.WriteString("(")
				writeVerifiedAmount()
				builder.WriteString(" + COALESCE((SELECT SUM(fna.amount) FROM finance_netting_allocations AS fna JOIN finance_nettings AS fnt ON fnt.id = fna.netting_id WHERE fna.bill_id = fb.id")
				builder.WriteString("), 0))")
			}
			switch progress {
			case biz.FeeLedgerUnverifiedUninvoiced, biz.FeeLedgerInvoicedUnverified:
				writeVerifiedAmount()
				builder.WriteString(" <= 0")
			case biz.FeeLedgerPartiallyVerifiedUninvoiced, biz.FeeLedgerInvoicedPartiallyVerified:
				writeVerifiedAmount()
				builder.WriteString(" > 0 AND ")
				writeSettledAmount()
				builder.WriteString(" < fb.total_amount")
			case biz.FeeLedgerVerifiedUninvoiced, biz.FeeLedgerCompleted:
				writeVerifiedAmount()
				builder.WriteString(" > 0 AND ")
				writeSettledAmount()
				builder.WriteString(" >= fb.total_amount")
			}
			builder.WriteString(")")
		}))
	}
}

type feeLedgerSummaryRow struct {
	Direction    string `json:"direction"`
	BaseCurrency string `json:"base_currency"`
	ActiveCount  int64  `json:"active_count"`
	BaseAmount   string `json:"base_amount"`
}

// feeLedgerBillLineQuery 是费用台账活动账单关系的统一加载条件：活动行、
// 有效开票链接、有效核销分摊与有效对冲分摊。列表与订单详情必须共用同一加载条件，
// 保证 bill_no 与 financial_progress 不产生两套口径。
func feeLedgerBillLineQuery(lineQuery *ent.FinanceBillLineQuery) {
	lineQuery.
		Where(
			financebillline.ActiveEQ(true),
		).
		WithBill(func(billQuery *ent.FinanceBillQuery) {
			billQuery.
				WithInvoiceLinks(func(linkQuery *ent.FinanceInvoiceBillQuery) {
					linkQuery.Where(
						financeinvoicebill.ActiveEQ(true),
						financeinvoicebill.HasInvoiceWith(financeinvoice.StatusEQ(financeinvoice.StatusISSUED)),
					)
				}).
				WithVerificationAllocations(func(allocationQuery *ent.FinanceVerificationAllocationQuery) {
					allocationQuery.Where()
				}).
				WithNettingAllocations(func(allocationQuery *ent.FinanceNettingAllocationQuery) {
					allocationQuery.Where()
				})
		})
}

// applyFeeLedgerBillProjection 把费用已经按 feeLedgerBillLineQuery 装载的活动账单关系
// 投影为账单号与财务进度。核销与对冲分别聚合后交领域规则判定付款进度，
// 禁止直接 join 两表聚合造成金额倍增；列表与订单详情共用本函数。
func applyFeeLedgerBillProjection(ledgerItem *biz.FeeLedgerItem, billLines []*ent.FinanceBillLine) error {
	if len(billLines) == 0 {
		return nil
	}
	bill, billErr := billLines[0].Edges.BillOrErr()
	if billErr != nil {
		return billErr
	}
	billAmount, parseErr := decimalOf(bill.TotalAmount)
	if parseErr != nil {
		return parseErr
	}
	invoiceLinks, linkErr := bill.Edges.InvoiceLinksOrErr()
	if linkErr != nil {
		return linkErr
	}
	verifiedAmount := decimal.Zero
	verificationAllocations, verificationErr := bill.Edges.VerificationAllocationsOrErr()
	if verificationErr != nil {
		return verificationErr
	}
	for _, allocation := range verificationAllocations {
		amount, amountErr := decimalOf(allocation.Amount)
		if amountErr != nil {
			return amountErr
		}
		verifiedAmount = verifiedAmount.Add(amount)
	}
	nettingAllocations, nettingErr := bill.Edges.NettingAllocationsOrErr()
	if nettingErr != nil {
		return nettingErr
	}
	nettedAmount := decimal.Zero
	for _, allocation := range nettingAllocations {
		amount, amountErr := decimalOf(allocation.Amount)
		if amountErr != nil {
			return amountErr
		}
		nettedAmount = nettedAmount.Add(amount)
	}
	ledgerItem.BillNo = bill.BillNo
	invoiced := decimal.Zero
	for _, link := range invoiceLinks {
		amount, err := decimalOf(link.Amount)
		if err != nil {
			return err
		}
		invoiced = invoiced.Add(amount)
	}
	ledgerItem.FinancialProgress = biz.ResolveFeeLedgerFinancialProgress(true, invoiced.GreaterThanOrEqual(billAmount), billAmount, verifiedAmount, nettedAmount)
	return nil
}

// feeLedgerOrderQuery 装载台账列表与订单详情共用的订单关系。
func feeLedgerOrderQuery(query *ent.OrderQuery) *ent.OrderQuery {
	return query.WithOrganization().WithCustomer()
}

// enrichFeeLedgerHouseNos 与主单读取使用相同的活动/本次终止关联，避免取到旧改配分单。
func enrichFeeLedgerHouseNos(ctx context.Context, client *ent.Client, items []*biz.FeeLedgerItem) error {
	if len(items) == 0 {
		return nil
	}
	ids := make([]uuid.UUID, 0, len(items))
	for _, item := range items {
		ids = append(ids, item.Fee.OrderID)
	}
	sea, err := client.SeaHouseBill.Query().Where(seahousebillent.OrderIDIn(ids...), seahousebillent.StatusNEQ(seahousebillent.StatusVOIDED), func(s *entsql.Selector) {
		link := entsql.Table(seamasterbillorderlinkent.Table)
		q := entsql.Select(link.C(seamasterbillorderlinkent.FieldOrderID)).From(link)
		q.Where(entsql.And(
			feeLedgerReadableMasterLink(q, false),
			entsql.EQ(link.C(seamasterbillorderlinkent.FieldDocumentStructure), seamasterbillorderlinkent.DocumentStructureHOUSE),
			entsql.ColumnsEQ(link.C(seamasterbillorderlinkent.FieldMasterBillID), s.C(seahousebillent.FieldMasterBillID)),
			entsql.ColumnsEQ(link.C(seamasterbillorderlinkent.FieldOrganizationID), s.C(seahousebillent.FieldOrganizationID)),
		))
		s.Where(entsql.In(s.C(seahousebillent.FieldOrderID), q))
	}).Select(seahousebillent.FieldOrderID, seahousebillent.FieldHouseNo).All(ctx)
	if err != nil {
		return err
	}
	air, err := client.AirHouseWaybill.Query().Where(airhouseent.OrderIDIn(ids...), func(s *entsql.Selector) {
		link := entsql.Table(airlinkent.Table)
		q := entsql.Select(link.C(airlinkent.FieldOrderID)).From(link)
		q.Where(entsql.And(
			feeLedgerReadableMasterLink(q, true),
			entsql.EQ(link.C(airlinkent.FieldDocumentMode), "HOUSE"),
			entsql.ColumnsEQ(link.C(airlinkent.FieldMasterWaybillID), s.C(airhouseent.FieldMasterWaybillID)),
			entsql.ColumnsEQ(link.C(airlinkent.FieldOrganizationID), s.C(airhouseent.FieldOrganizationID)),
		))
		s.Where(entsql.In(s.C(airhouseent.FieldOrderID), q))
	}).Select(airhouseent.FieldOrderID, airhouseent.FieldHouseNo).All(ctx)
	if err != nil {
		return err
	}
	numbers := make(map[uuid.UUID]string, len(sea)+len(air))
	for _, house := range sea {
		numbers[house.OrderID] = house.HouseNo
	}
	for _, house := range air {
		numbers[house.OrderID] = house.HouseNo
	}
	for _, item := range items {
		item.Fee.OrderHouseNo = numbers[item.Fee.OrderID]
	}
	return nil
}

func NewSettlementRepo(data *Data) biz.SettlementRepo {
	return &settlementRepo{data: data}
}

func (r *settlementRepo) ListFinanceSettlementParties(ctx context.Context, organizationID uuid.UUID, keyword string, page, pageSize int) ([]*biz.FinanceSettlementPartyOption, int64, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, 0, err
	}
	query := client.Partner.Query().Where(partner.OrganizationIDEQ(organizationID), partner.EnabledEQ(true))
	if keyword != "" {
		query.Where(partner.Or(
			partner.CodeContainsFold(keyword),
			partner.LegalNameContainsFold(keyword),
			partner.SearchKeywordsContainsFold(keyword),
			partner.HasAliasesWith(partneralias.Or(partneralias.AliasNameContainsFold(keyword), partneralias.SearchKeywordsContainsFold(keyword))),
		))
	}
	total, err := query.Count(ctx)
	if err != nil {
		return nil, 0, err
	}
	items, err := query.Order(partner.ByLegalName(), partner.ByID()).Offset((page - 1) * pageSize).Limit(pageSize).All(ctx)
	if err != nil {
		return nil, 0, err
	}
	partnerIDs := make([]uuid.UUID, 0, len(items))
	for _, item := range items {
		partnerIDs = append(partnerIDs, item.ID)
	}
	creditSummaries, err := partnerCreditSummaries(ctx, client, organizationID, partnerIDs)
	if err != nil {
		return nil, 0, err
	}
	result := make([]*biz.FinanceSettlementPartyOption, 0, len(items))
	for _, item := range items {
		result = append(result, &biz.FinanceSettlementPartyOption{
			ID: item.ID.String(), Code: partnerCodeValue(item.Code), Name: item.LegalName, IsCasual: item.IsCasual,
			CreditExceeded: biz.PartnerCreditExceeded(creditSummaries[item.ID]),
		})
	}
	return result, int64(total), nil
}

func (r *settlementRepo) ResolveFeeLedgerOrganization(ctx context.Context, organizationIDs, feeIDs []uuid.UUID) (uuid.UUID, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return uuid.Nil, err
	}
	items, err := client.OrderFee.Query().Where(orderfee.IDIn(feeIDs...), orderfee.HasOrderWith(order.OrganizationIDIn(organizationIDs...))).WithOrder().All(ctx)
	if err != nil {
		return uuid.Nil, err
	}
	if len(items) != len(feeIDs) {
		return uuid.Nil, biz.ErrFinanceLedgerInvalidArgument
	}
	organizationID := items[0].Edges.Order.OrganizationID
	for _, item := range items[1:] {
		if item.Edges.Order.OrganizationID != organizationID {
			return uuid.Nil, biz.ErrFinanceLedgerInvalidArgument
		}
	}
	return organizationID, nil
}

func (r *settlementRepo) GetFeeLedgerOrderDetail(ctx context.Context, organizationIDs []uuid.UUID, orderID uuid.UUID) (*biz.FeeLedgerOrderDetail, error) {
	var result *biz.FeeLedgerOrderDetail
	err := r.data.withReadSnapshot(ctx, func(snapshotCtx context.Context) error {
		var err error
		result, err = r.getFeeLedgerOrderDetail(snapshotCtx, organizationIDs, orderID)
		return err
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

func (r *settlementRepo) getFeeLedgerOrderDetail(ctx context.Context, organizationIDs []uuid.UUID, orderID uuid.UUID) (*biz.FeeLedgerOrderDetail, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	item, err := feeLedgerOrderQuery(client.Order.Query().
		Where(order.IDEQ(orderID), order.OrganizationIDIn(organizationIDs...))).
		WithFees(func(query *ent.OrderFeeQuery) {
			query.WithSettlementParty().
				WithFinanceBillLines(feeLedgerBillLineQuery).
				Order(orderfee.ByCreatedAt(entsql.OrderDesc()), orderfee.ByID())
		}).
		Only(ctx)
	if err != nil {
		return nil, mapEntError(err, biz.ErrFinanceLedgerInvalidArgument, nil)
	}
	organization, err := item.Edges.OrganizationOrErr()
	if err != nil {
		return nil, err
	}
	customer, err := item.Edges.CustomerOrErr()
	if err != nil {
		return nil, err
	}
	pending, pendingErr := client.OrderFeeSupplementRequest.Query().Where(supplementent.OrderIDEQ(item.ID), supplementent.StatusEQ(supplementent.StatusPENDING)).Exist(ctx)
	if pendingErr != nil {
		return nil, pendingErr
	}
	pendingCorrection, err := client.OrderFeeCorrectionRequest.Query().Where(correctionent.OrderIDEQ(item.ID), correctionent.StatusEQ(correctionent.StatusPENDING)).Exist(ctx)
	if err != nil {
		return nil, err
	}
	feeIDs := make([]uuid.UUID, 0, len(item.Edges.Fees))
	for _, f := range item.Edges.Fees {
		feeIDs = append(feeIDs, f.ID)
	}
	pendingSources, err := pendingCorrectionSourceFees(ctx, client, feeIDs)
	if err != nil {
		return nil, err
	}
	detail := &biz.FeeLedgerOrderDetail{OrderID: item.ID.String(), OrderNo: item.OrderNo, Business: string(item.BusinessType), CustomerName: customer.LegalName, OrganizationID: item.OrganizationID, OrganizationName: organization.Name}
	buckets := make(map[string]*biz.FeeLedgerBaseCurrencyAmount)
	for _, feeEntity := range item.Edges.Fees {
		fee, convertErr := orderFeeToBiz(feeEntity)
		if convertErr != nil {
			return nil, convertErr
		}
		if !biz.IsCurrentFee(fee) && !(fee.EconomicEffect == biz.OrderFeeEconomicDecrease && fee.AccountingRequired) {
			continue
		}
		ledgerItem := &biz.FeeLedgerItem{OrderLocked: item.LockedAt != nil, HasPendingFeeSupplement: pending, HasPendingFeeCorrection: pendingCorrection, CanBill: biz.RequiresAccounting(fee) && !fee.HasActiveBill && !pendingSources[fee.ID], Fee: fee, OrganizationID: item.OrganizationID, OrganizationName: organization.Name, OrderNo: item.OrderNo, Business: string(item.BusinessType), CustomerID: customer.ID, CustomerName: customer.LegalName, FinancialProgress: biz.FeeLedgerUnbilled}
		if fee.HasActiveBill {
			ledgerItem.BlockedReasons = append(ledgerItem.BlockedReasons, "费用已进入有效账单")
		}
		billLines, edgeErr := feeEntity.Edges.FinanceBillLinesOrErr()
		if edgeErr != nil {
			return nil, edgeErr
		}
		if projectionErr := applyFeeLedgerBillProjection(ledgerItem, billLines); projectionErr != nil {
			return nil, projectionErr
		}
		detail.Items = append(detail.Items, ledgerItem)
		bucket := buckets[fee.BaseCurrency]
		if bucket == nil {
			bucket = &biz.FeeLedgerBaseCurrencyAmount{BaseCurrency: fee.BaseCurrency}
			buckets[fee.BaseCurrency] = bucket
		}
		if fee.Direction == biz.OrderFeeReceivable {
			if biz.IsCurrentFee(fee) {
				bucket.ReceivableBaseAmount = bucket.ReceivableBaseAmount.Add(fee.BaseCurrencyAmount)
			}
		} else {
			if biz.IsCurrentFee(fee) {
				bucket.PayableBaseAmount = bucket.PayableBaseAmount.Add(fee.BaseCurrencyAmount)
			}
		}
	}
	for _, bucket := range buckets {
		bucket.ProfitBaseAmount = bucket.ReceivableBaseAmount.Sub(bucket.PayableBaseAmount)
		detail.AmountsByBaseCurrency = append(detail.AmountsByBaseCurrency, *bucket)
	}
	sort.Slice(detail.AmountsByBaseCurrency, func(i, j int) bool {
		return detail.AmountsByBaseCurrency[i].BaseCurrency < detail.AmountsByBaseCurrency[j].BaseCurrency
	})
	if err := enrichFeeLedgerMasterNos(ctx, client, detail.Items); err != nil {
		return nil, err
	}
	if err := enrichFeeLedgerHouseNos(ctx, client, detail.Items); err != nil {
		return nil, err
	}
	if err := enrichFeeLedgerBalances(ctx, client, detail.Items, item.Edges.Fees); err != nil {
		return nil, err
	}
	return detail, nil
}

func (r *settlementRepo) ListFeeLedger(ctx context.Context, organizationIDs []uuid.UUID, filter biz.FeeLedgerFilter) (*biz.FeeLedgerResult, error) {
	var result *biz.FeeLedgerResult
	err := r.data.withReadSnapshot(ctx, func(snapshotCtx context.Context) error {
		var err error
		result, err = r.listFeeLedger(snapshotCtx, organizationIDs, filter)
		return err
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

func feeLedgerFeeNamePredicate(organizationIDs []uuid.UUID, keyword string) predicate.OrderFee {
	return orderfee.Or(
		orderfee.FeeCodeContainsFold(keyword),
		orderfee.FeeNameContainsFold(keyword),
		orderfee.FeeNameEnContainsFold(keyword),
		orderfee.SearchKeywordsContainsFold(keyword),
		orderfee.HasFeeSettingWith(
			feesettingent.OrganizationIDIn(organizationIDs...),
			feesettingent.Or(feesettingent.AliasNameContainsFold(keyword), feesettingent.SearchKeywordsContainsFold(keyword)),
		),
	)
}

func feeLedgerPersonnelNamePredicate(role orderpersonnelent.Role, name string) predicate.Order {
	return order.HasPersonnelWith(
		orderpersonnelent.RoleEQ(role),
		orderpersonnelent.HasUserWith(userent.Or(
			userent.DisplayNameContainsFold(name),
			userent.SearchKeywordsContainsFold(name),
		)),
	)
}

func (r *settlementRepo) listFeeLedger(ctx context.Context, organizationIDs []uuid.UUID, filter biz.FeeLedgerFilter) (*biz.FeeLedgerResult, error) {
	client, err := r.data.client(ctx)
	if err != nil {
		return nil, err
	}
	predicates := []predicate.OrderFee{orderfee.HasOrderWith(order.OrganizationIDIn(organizationIDs...)), orderfee.Or(currentOrderFeePredicate(), orderfee.And(orderfee.EconomicEffectEQ(orderfee.EconomicEffectDECREASE), accountingOrderFeePredicate()))}
	if filter.Keyword != "" {
		predicates = append(predicates, orderfee.Or(
			feeLedgerFeeNamePredicate(organizationIDs, filter.Keyword),
			orderfee.HasOrderWith(order.OrderNoContainsFold(filter.Keyword)),
			orderfee.HasOrderWith(feeLedgerMasterNoPredicate(filter.Keyword)),
			orderfee.HasSettlementPartyWith(financePartyKeywordPredicate(filter.Keyword)),
			orderfee.HasOrderWith(order.HasCustomerWith(financePartyKeywordPredicate(filter.Keyword))),
			orderfee.HasFinanceBillLinesWith(
				financebillline.ActiveEQ(true),
				financebillline.HasBillWith(
					financebill.BillNoContainsFold(filter.Keyword),
				),
			),
		))
	}
	if filter.MasterNo != "" {
		predicates = append(predicates, orderfee.HasOrderWith(feeLedgerMasterNoPredicate(filter.MasterNo)))
	}
	if filter.OrderNo != "" {
		predicates = append(predicates, orderfee.HasOrderWith(order.OrderNoContainsFold(filter.OrderNo)))
	}
	if filter.HouseNo != "" {
		predicates = append(predicates, orderfee.HasOrderWith(order.Or(
			order.HasSeaHouseBillsWith(
				seahousebillent.OrganizationIDIn(organizationIDs...),
				seahousebillent.StatusNEQ(seahousebillent.StatusVOIDED),
				seahousebillent.HouseNoContainsFold(filter.HouseNo),
			),
			airOrderNumberContainsFold(filter.HouseNo, true, false),
		)))
	}
	if filter.FeeName != "" {
		predicates = append(predicates, feeLedgerFeeNamePredicate(organizationIDs, filter.FeeName))
	}
	if filter.InvoiceNo != "" {
		predicates = append(predicates, orderfee.HasFinanceBillLinesWith(
			financebillline.ActiveEQ(true),
			financebillline.HasInvoiceAllocationsWith(
				financeinvoicefeeallocationent.HasInvoiceBillWith(
					financeinvoicebill.ActiveEQ(true),
					financeinvoicebill.HasInvoiceWith(
						financeinvoice.StatusEQ(financeinvoice.StatusISSUED),
						financeinvoice.Or(
							financeinvoice.TaxInvoiceNoContainsFold(filter.InvoiceNo),
							financeinvoice.RecordNoContainsFold(filter.InvoiceNo),
						),
					),
				),
			),
		))
	}
	if filter.Consignee != "" {
		predicates = append(predicates, orderfee.HasOrderWith(order.Or(
			order.ConsigneeShortNameContainsFold(filter.Consignee),
			order.ConsigneeSearchKeywordsContainsFold(filter.Consignee),
		)))
	}
	if filter.Shipper != "" {
		predicates = append(predicates, orderfee.HasOrderWith(order.Or(
			order.ShipperShortNameContainsFold(filter.Shipper),
			order.ShipperSearchKeywordsContainsFold(filter.Shipper),
		)))
	}
	if filter.SalesName != "" {
		predicates = append(predicates, orderfee.HasOrderWith(feeLedgerPersonnelNamePredicate(orderpersonnelent.RoleSALES, filter.SalesName)))
	}
	if filter.OperatorName != "" {
		predicates = append(predicates, orderfee.HasOrderWith(feeLedgerPersonnelNamePredicate(orderpersonnelent.RoleOPERATOR, filter.OperatorName)))
	}
	if filter.VesselName != "" || filter.VoyageNo != "" {
		execPreds := make([]predicate.SeaTransportExecution, 0, 2)
		if filter.VesselName != "" {
			execPreds = append(execPreds, seatransportexecutionent.VesselNameContainsFold(filter.VesselName))
		}
		if filter.VoyageNo != "" {
			execPreds = append(execPreds, seatransportexecutionent.VoyageNoContainsFold(filter.VoyageNo))
		}
		predicates = append(predicates, orderfee.HasOrderWith(order.HasSeaMasterBillLinksWith(
			seamasterbillorderlinkent.StatusEQ(seamasterbillorderlinkent.StatusACTIVE),
			seamasterbillorderlinkent.HasTransportExecutionWith(execPreds...),
		)))
	}
	if filter.BusinessType != "" {
		predicates = append(predicates, orderfee.HasOrderWith(order.BusinessTypeEQ(order.BusinessType(filter.BusinessType))))
	}
	if filter.Direction != "" {
		predicates = append(predicates, orderfee.DirectionEQ(orderfee.Direction(filter.Direction)))
	}
	if filter.SettlementPartyID != nil {
		predicates = append(predicates, orderfee.SettlementPartyIDEQ(*filter.SettlementPartyID))
	}
	if filter.CustomerID != nil {
		predicates = append(predicates, orderfee.HasOrderWith(order.CustomerIDEQ(*filter.CustomerID)))
	}
	if filter.Currency != "" {
		predicates = append(predicates, orderfee.CurrencyEQ(filter.Currency))
	}
	if filter.BillNo != "" {
		predicates = append(predicates, orderfee.HasFinanceBillLinesWith(
			financebillline.ActiveEQ(true),
			financebillline.HasBillWith(
				financebill.BillNoContainsFold(filter.BillNo),
			),
		))
	}
	if filter.CreatedDateFrom != "" {
		if day, err := time.ParseInLocation("2006-01-02", filter.CreatedDateFrom, biz.ExchangeRateBusinessLocation()); err == nil {
			predicates = append(predicates, orderfee.CreatedAtGTE(day))
		}
	}
	if filter.CreatedDateTo != "" {
		if day, err := time.ParseInLocation("2006-01-02", filter.CreatedDateTo, biz.ExchangeRateBusinessLocation()); err == nil {
			predicates = append(predicates, orderfee.CreatedAtLT(day.AddDate(0, 0, 1)))
		}
	}
	if filter.OrderLocked != nil {
		p := order.LockedAtNotNil()
		if !*filter.OrderLocked {
			p = order.LockedAtIsNil()
		}
		predicates = append(predicates, orderfee.HasOrderWith(p))
	}
	if filter.FinancialProgress != "" {
		predicates = append(predicates, feeLedgerFinancialProgressPredicate(filter.FinancialProgress))
	}

	if filter.HasPendingFeeSupplement != nil {
		p := order.HasFeeSupplementRequestsWith(supplementent.StatusEQ(supplementent.StatusPENDING))
		if !*filter.HasPendingFeeSupplement {
			p = order.Not(p)
		}
		predicates = append(predicates, orderfee.HasOrderWith(p))
	}
	baseQuery := client.OrderFee.Query().Where(predicates...)
	matchedSummary, matchedErr := loadFinanceLedgerMatchedSummary(ctx, baseQuery.Clone().GroupBy(orderfee.FieldDirection, orderfee.FieldCurrency, orderfee.FieldBaseCurrency).Aggregate(financeLedgerMatchedAggregates(orderfee.FieldTotalAmount, orderfee.FieldBaseCurrencyAmount)...).Scan)
	if matchedErr != nil {
		return nil, matchedErr
	}

	total := int(matchedSummary.Count)
	summaryRows := make([]feeLedgerSummaryRow, 0)
	if err := baseQuery.Clone().Where(currentOrderFeePredicate()).
		GroupBy(orderfee.FieldDirection, orderfee.FieldBaseCurrency).
		Aggregate(
			ent.As(ent.Count(), "active_count"),
			ent.As(ent.Sum(orderfee.FieldBaseCurrencyAmount), "base_amount"),
		).
		Scan(ctx, &summaryRows); err != nil {
		return nil, err
	}
	summary := biz.FeeLedgerSummary{}
	buckets := make(map[string]*biz.FeeLedgerBaseCurrencyAmount, len(summaryRows))
	for _, row := range summaryRows {
		amount, parseErr := decimalOf(row.BaseAmount)
		if parseErr != nil {
			return nil, parseErr
		}
		summary.ActiveCount += row.ActiveCount
		bucket := buckets[row.BaseCurrency]
		if bucket == nil {
			bucket = &biz.FeeLedgerBaseCurrencyAmount{BaseCurrency: row.BaseCurrency}
			buckets[row.BaseCurrency] = bucket
		}
		if row.Direction == string(orderfee.DirectionRECEIVABLE) {
			bucket.ReceivableBaseAmount = bucket.ReceivableBaseAmount.Add(amount)
		} else {
			bucket.PayableBaseAmount = bucket.PayableBaseAmount.Add(amount)
		}
	}
	for _, bucket := range buckets {
		bucket.ProfitBaseAmount = bucket.ReceivableBaseAmount.Sub(bucket.PayableBaseAmount)
		summary.AmountsByBaseCurrency = append(summary.AmountsByBaseCurrency, *bucket)
	}
	sort.Slice(summary.AmountsByBaseCurrency, func(i, j int) bool {
		return summary.AmountsByBaseCurrency[i].BaseCurrency < summary.AmountsByBaseCurrency[j].BaseCurrency
	})

	items, err := baseQuery.Clone().
		WithSettlementParty().
		WithOrder(func(query *ent.OrderQuery) { feeLedgerOrderQuery(query) }).
		WithFinanceBillLines(feeLedgerBillLineQuery).
		Order(orderfee.ByCreatedAt(entsql.OrderDesc()), orderfee.ByID(entsql.OrderDesc())).
		Offset((filter.Page - 1) * filter.PageSize).
		Limit(filter.PageSize).
		All(ctx)
	if err != nil {
		return nil, err
	}
	if len(items) == 0 {
		return &biz.FeeLedgerResult{MatchedSummary: matchedSummary, Items: []*biz.FeeLedgerItem{}, Total: int64(total), Summary: summary}, nil
	}
	orders := make([]*ent.Order, 0, len(items))
	for _, item := range items {
		orders = append(orders, item.Edges.Order)
	}
	feeIDs := make([]uuid.UUID, 0, len(items))
	for _, item := range items {
		feeIDs = append(feeIDs, item.ID)
	}
	pendingSources, err := pendingCorrectionSourceFees(ctx, client, feeIDs)
	if err != nil {
		return nil, err
	}
	orderIDs := make([]uuid.UUID, 0, len(orders))
	for _, row := range orders {
		orderIDs = append(orderIDs, row.ID)
	}
	supplements, err := client.OrderFeeSupplementRequest.Query().Where(supplementent.OrderIDIn(orderIDs...), supplementent.StatusEQ(supplementent.StatusPENDING)).All(ctx)
	if err != nil {
		return nil, err
	}
	corrections, err := client.OrderFeeCorrectionRequest.Query().Where(correctionent.OrderIDIn(orderIDs...), correctionent.StatusEQ(correctionent.StatusPENDING)).All(ctx)
	if err != nil {
		return nil, err
	}
	pendingSupplements := map[uuid.UUID]bool{}
	pendingCorrections := map[uuid.UUID]bool{}
	for _, row := range supplements {
		pendingSupplements[row.OrderID] = true
	}
	for _, row := range corrections {
		pendingCorrections[row.OrderID] = true
	}
	resultItems := make([]*biz.FeeLedgerItem, 0, len(items))
	for _, item := range items {
		fee, convertErr := orderFeeToBiz(item)
		if convertErr != nil {
			return nil, convertErr
		}
		businessOrder, edgeErr := item.Edges.OrderOrErr()
		if edgeErr != nil {
			return nil, edgeErr
		}
		customer, edgeErr := businessOrder.Edges.CustomerOrErr()
		if edgeErr != nil {
			return nil, edgeErr
		}
		ledgerItem := &biz.FeeLedgerItem{
			Fee:               fee,
			OrganizationID:    businessOrder.OrganizationID,
			OrderNo:           businessOrder.OrderNo,
			Business:          string(businessOrder.BusinessType),
			CustomerID:        customer.ID,
			CustomerName:      customer.LegalName,
			FinancialProgress: biz.FeeLedgerUnbilled,
		}
		organization, organizationErr := businessOrder.Edges.OrganizationOrErr()
		if organizationErr != nil {
			return nil, organizationErr
		}
		ledgerItem.OrganizationName = organization.Name
		ledgerItem.OrderLocked = businessOrder.LockedAt != nil
		ledgerItem.HasPendingFeeSupplement = pendingSupplements[businessOrder.ID]
		ledgerItem.HasPendingFeeCorrection = pendingCorrections[businessOrder.ID]
		ledgerItem.CanBill = biz.RequiresAccounting(fee) && !fee.HasActiveBill && !pendingSources[fee.ID]
		if pendingSources[fee.ID] {
			ledgerItem.BlockedReasons = append(ledgerItem.BlockedReasons, "原费用存在待审更正，暂不能建账")
		}
		if fee.HasActiveBill {
			ledgerItem.BlockedReasons = append(ledgerItem.BlockedReasons, "费用已进入有效账单")
		}
		billLines, edgeErr := item.Edges.FinanceBillLinesOrErr()
		if edgeErr != nil {
			return nil, edgeErr
		}
		if projectionErr := applyFeeLedgerBillProjection(ledgerItem, billLines); projectionErr != nil {
			return nil, projectionErr
		}
		resultItems = append(resultItems, ledgerItem)
	}
	if err := enrichFeeLedgerMasterNos(ctx, client, resultItems); err != nil {
		return nil, err
	}
	if err := enrichFeeLedgerHouseNos(ctx, client, resultItems); err != nil {
		return nil, err
	}
	if err := enrichFeeLedgerBalances(ctx, client, resultItems, items); err != nil {
		return nil, err
	}
	result := &biz.FeeLedgerResult{MatchedSummary: matchedSummary,
		Items:   resultItems,
		Total:   int64(total),
		Summary: summary,
	}
	return result, nil
}

var _ biz.SettlementRepo = (*settlementRepo)(nil)
